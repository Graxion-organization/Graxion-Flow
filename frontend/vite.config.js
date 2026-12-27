const { defineConfig, loadEnv, transformWithEsbuild } = require('vite');
const react = require('@vitejs/plugin-react');
const path = require('path');

function jsAsJsxPlugin() {
  return {
    name: 'graxion-js-as-jsx',
    enforce: 'pre',
    async transform(code, id) {
      if (!id.includes('/src/') || !id.endsWith('.js')) return null;
      return transformWithEsbuild(code, id, {
        loader: 'jsx',
        jsx: 'automatic',
      });
    },
  };
}

function compileRoutePattern(pattern) {
  const keys = [];
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
  return { regex: new RegExp(`^${escaped}/?$`), keys };
}

function attachExpressHelpers(req, res, params) {
  req.params = params || {};
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.cookie = (name, value, opts = {}) => {
    const parts = [`${name}=${encodeURIComponent(value)}`];
    parts.push(`Path=${opts.path || '/'}`);
    if (opts.httpOnly) parts.push('HttpOnly');
    if (opts.secure) parts.push('Secure');
    if (opts.sameSite) parts.push(`SameSite=${opts.sameSite}`);
    const existing = res.getHeader('Set-Cookie');
    if (!existing) {
      res.setHeader('Set-Cookie', [parts.join('; ')]);
    } else if (Array.isArray(existing)) {
      res.setHeader('Set-Cookie', [...existing, parts.join('; ')]);
    } else {
      res.setHeader('Set-Cookie', [existing, parts.join('; ')]);
    }
    return res;
  };
  res.json = (payload) => {
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(payload));
    return res;
  };
}

function setupProxyMockPlugin() {
  return {
    name: 'graxion-dev-api-mock',
    configureServer(server) {
      const setupProxyPath = path.resolve(__dirname, 'src/setupProxy.js');
      const setupProxy = require(setupProxyPath);
      const routes = [];
      const middlewares = [];

      const register = (method, pathOrList, handler) => {
        const list = Array.isArray(pathOrList) ? pathOrList : [pathOrList];
        for (const p of list) {
          routes.push({ method, ...compileRoutePattern(p), handler });
        }
      };

      const appShim = {
        get: (p, h) => register('GET', p, h),
        post: (p, h) => register('POST', p, h),
        put: (p, h) => register('PUT', p, h),
        patch: (p, h) => register('PATCH', p, h),
        delete: (p, h) => register('DELETE', p, h),
        use: (prefix, h) => middlewares.push({ prefix, handler: h }),
      };

      setupProxy(appShim);

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '/';
        const qIndex = rawUrl.indexOf('?');
        const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
        const method = (req.method || 'GET').toUpperCase();

        if (!pathname.startsWith('/api')) {
          return next();
        }

        for (const route of routes) {
          if (route.method !== method) continue;
          const match = pathname.match(route.regex);
          if (match) {
            const params = {};
            route.keys.forEach((k, idx) => {
              params[k] = decodeURIComponent(match[idx + 1] || '');
            });
            attachExpressHelpers(req, res, params);
            return route.handler(req, res, next);
          }
        }

        for (const mw of middlewares) {
          if (pathname === mw.prefix || pathname.startsWith(`${mw.prefix}/`)) {
            attachExpressHelpers(req, res, {});
            return mw.handler(req, res, next);
          }
        }

        return next();
      });
    },
  };
}

module.exports = defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'REACT_APP_']);
  const reactAppEnvKeys = [
    'REACT_APP_API_URL',
    'REACT_APP_META_APP_ID',
    'REACT_APP_META_CONFIG_ID',
    'REACT_APP_META_API_VERSION',
    'REACT_APP_CENTRAL_ANALYTICS_URL',
  ];

  const define = {
    'process.env.NODE_ENV': JSON.stringify(mode === 'production' ? 'production' : 'development'),
  };
  for (const key of reactAppEnvKeys) {
    define[`process.env.${key}`] = JSON.stringify(env[key]);
  }

  return {
    plugins: [jsAsJsxPlugin(), react(), setupProxyMockPlugin()],
    define,
    optimizeDeps: {
      esbuildOptions: {
        loader: {
          '.js': 'jsx',
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      hmr: false,
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: true,
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            motion: ['framer-motion'],
            charts: ['recharts'],
            flow: ['reactflow'],
            markdown: ['react-markdown'],
          },
        },
      },
    },
  };
});
