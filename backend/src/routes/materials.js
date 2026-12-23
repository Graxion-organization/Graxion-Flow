const express = require('express');
const path = require('path');
const crypto = require('crypto');
const logger = require('../utils/logger');
const { protect, restrictTo } = require('../middleware/auth');

const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('cloudinary').v2;
const Material = require('../models/Material');
const { pdfQueue } = require('../workers/pdfQueue');

const router = express.Router();

const pdfFileFilter = (req, file, cb) => {
  const isPdfMime = file.mimetype === 'application/pdf';
  const isPdfExt = path.extname(String(file.originalname || '')).toLowerCase() === '.pdf';
  if (isPdfMime || isPdfExt) return cb(null, true);
  return cb(new Error('Only PDF files are allowed'), false);
};

let upload;

// Check if Cloudinary is configured, otherwise fallback to local memory storage for the MVP
if (process.env.CLOUDINARY_CLOUD_NAME) {
  const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
      folder: 'ai-teacher/materials',
      allowed_formats: ['pdf'],
    },
  });
  upload = multer({
    storage,
    fileFilter: pdfFileFilter,
    limits: { fileSize: 10 * 1024 * 1024 },
  });
} else {
  // Safe local fallback so the user doesn't crash when testing locally
  const fs = require('fs');
  const uploadDir = path.resolve('uploads');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const safeBase = path.basename(String(file.originalname || 'file.pdf')).replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeBase}`);
    },
  });
  upload = multer({
    storage,
    fileFilter: pdfFileFilter,
    limits: { fileSize: 10 * 1024 * 1024 },
  });
}

// @desc    Upload a new material (PDF/Note)
// @route   POST /api/materials/upload
// @access  Private/Admin
router.post('/upload', protect, restrictTo('admin', 'superadmin'), upload.single('file'), async (req, res) => {
  try {
    const { courseId, type } = req.body;
    
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const newMaterial = new Material({
      courseId,
      type: type || 'PDF',
      url: req.file.path,
      cloudinaryId: req.file.filename,
      status: 'pending'
    });

    await newMaterial.save();

    // Add to BullMQ queue for PDF processing or process locally
    if (process.env.USE_REDIS === 'true') {
      await pdfQueue.add('process-pdf', {
        materialId: newMaterial._id,
        url: newMaterial.url
      });
    } else {
      // Process it right now so the user can see it work locally
      const { processPdf } = require('../workers/pdfWorker');
      processPdf({ data: { materialId: newMaterial._id, url: newMaterial.url } })
        .catch(err => logger.error('Local Processing Error:', err));
    }

    res.status(201).json({
      message: 'File uploaded successfully and queued for processing',
      material: newMaterial
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @desc    Get material status
// @route   GET /api/materials/:id
// @access  Private
router.get('/:id', protect, async (req, res) => {
  try {
    const material = await Material.findById(req.params.id);
    if (!material) {
      return res.status(404).json({ message: 'Material not found' });
    }
    res.json(material);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
