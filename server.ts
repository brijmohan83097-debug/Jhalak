import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { supabaseAdmin, isSupabaseAdminConfigured, SUPABASE_ADMIN_URL } from './src/lib/supabase-admin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const isProd = process.env.NODE_ENV === 'production';
const portArgIdx = process.argv.indexOf('--port');
const cliPort = portArgIdx !== -1 ? parseInt(process.argv[portArgIdx + 1] || '', 10) : NaN;
const envPort = parseInt(process.env.PORT || '', 10);
const PORT = !isNaN(cliPort) ? cliPort : isProd && !isNaN(envPort) ? envPort : 3000;

// Ensure uploads directory exists
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Enable CORS, Cross-Origin-Resource-Policy, and JSON parsing
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS, PUT, DELETE');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Range, Authorization, X-Post-Id, X-Filename, X-Owner-Id');
  res.header('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Type');
  res.header('Cross-Origin-Resource-Policy', 'cross-origin');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json({ limit: '120mb' }));
app.use(express.urlencoded({ extended: true, limit: '120mb' }));

// Supabase status & server-side authenticated upload routes
app.get('/api/supabase/health', (_req, res) => {
  res.json({
    ok: true,
    provider: 'supabase',
    url: SUPABASE_ADMIN_URL,
    anonConfigured: Boolean(process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY']),
    serviceRoleConfigured: isSupabaseAdminConfigured,
  });
});

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 105 * 1024 * 1024,
  },
});

app.post('/api/supabase/upload', memoryUpload.single('media'), async (req, res) => {
  try {
    if (!supabaseAdmin) {
      res.status(503).json({
        error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized: Missing Supabase access token.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !userData?.user) {
      res.status(401).json({ error: 'Unauthorized: Invalid Supabase access token.' });
      return;
    }

    if (!req.file || req.file.size <= 0) {
      res.status(400).json({ error: 'No valid media file uploaded.' });
      return;
    }

    const allowedFolders = new Set(['reels', 'photos', 'thumbnails', 'stories', 'avatars', 'audio']);
    const rawFolder = String(req.body?.folder || req.query?.folder || 'reels')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    const folder = allowedFolders.has(rawFolder) ? rawFolder : 'reels';

    const allowedImageMimes: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'image/gif': '.gif',
    };
    const allowedVideoMimes: Record<string, string> = {
      'video/mp4': '.mp4',
      'video/webm': '.webm',
      'video/quicktime': '.mov',
      'video/x-m4v': '.mp4',
      'video/3gpp': '.3gp',
    };
    const allowedAudioMimes: Record<string, string> = {
      'audio/mpeg': '.mp3',
      'audio/mp3': '.mp3',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/wave': '.wav',
      'audio/mp4': '.m4a',
      'audio/x-m4a': '.m4a',
      'audio/m4a': '.m4a',
      'audio/aac': '.m4a',
      'audio/ogg': '.ogg',
      'audio/webm': '.webm',
    };

    const baseMime = String(req.file.mimetype || '').split(';')[0].trim().toLowerCase();
    const isImage = baseMime in allowedImageMimes;
    const isVideo = baseMime in allowedVideoMimes;
    const isAudio = baseMime in allowedAudioMimes;

    if (!isImage && !isVideo && !isAudio) {
      res.status(400).json({ error: 'Unsupported media file type.' });
      return;
    }
    if (folder === 'audio' && !isAudio) {
      res.status(400).json({ error: 'Audio folder accepts only supported audio formats.' });
      return;
    }
    if ((folder === 'photos' || folder === 'thumbnails' || folder === 'avatars') && !isImage) {
      res.status(400).json({ error: 'Image folder accepts only JPG, PNG, WebP, or GIF files.' });
      return;
    }
    if (folder === 'reels' && !isVideo) {
      res.status(400).json({ error: 'Reels folder accepts only supported video formats.' });
      return;
    }

    const maxBytes = isAudio
      ? 25 * 1024 * 1024
      : isVideo
      ? 105 * 1024 * 1024
      : folder === 'avatars' || folder === 'thumbnails'
      ? 10 * 1024 * 1024
      : 15 * 1024 * 1024;
    if (req.file.size > maxBytes) {
      res.status(413).json({
        error: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
      });
      return;
    }

    const safeExt = isAudio
      ? allowedAudioMimes[baseMime]
      : isVideo
      ? allowedVideoMimes[baseMime]
      : allowedImageMimes[baseMime];
    const rawName = String(req.body?.filename || req.file.originalname || `media_${Date.now()}`);
    const baseWithoutExt = path.basename(rawName).replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = `${baseWithoutExt || `media_${Date.now()}`}${safeExt}`;
    const storagePath = `${folder}/${userData.user.id}/${safeName}`;

    const { error: uploadErr } = await supabaseAdmin.storage
      .from('media')
      .upload(storagePath, req.file.buffer, {
        contentType: baseMime,
        upsert: true,
      });

    if (uploadErr) {
      res.status(500).json({ error: uploadErr.message || 'Supabase Storage upload failed.' });
      return;
    }

    const { data: urlData } = supabaseAdmin.storage.from('media').getPublicUrl(storagePath);
    res.json({
      success: true,
      path: storagePath,
      url: urlData.publicUrl,
      relativeUrl: urlData.publicUrl,
    });
  } catch (err: any) {
    console.error('[Server] Supabase upload error:', err);
    res.status(500).json({ error: err?.message || 'Failed to upload to Supabase Storage.' });
  }
});

// Multer storage engine
const storageEngine = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const queryFilename = typeof req.query?.filename === 'string' ? req.query.filename : '';
    const queryPostId = typeof req.query?.postId === 'string' ? req.query.postId : '';
    const headerFilename = typeof req.headers['x-filename'] === 'string' ? req.headers['x-filename'] : '';
    const headerPostId = typeof req.headers['x-post-id'] === 'string' ? req.headers['x-post-id'] : '';
    const bodyFilename = req.body && typeof req.body.filename === 'string' ? req.body.filename : '';
    const bodyPostId = req.body && typeof (req.body.id || req.body.postId) === 'string' ? (req.body.id || req.body.postId) : '';

    const rawName = queryFilename || headerFilename || bodyFilename || file.originalname || '';
    const cleanBase = path.basename(rawName).replace(/[^a-zA-Z0-9_\-\.]/g, '_');
    const ext = path.extname(cleanBase).toLowerCase() || (file.mimetype.includes('video') ? (file.mimetype.includes('webm') ? '.webm' : '.mp4') : '.jpg');
    
    const specifiedId = queryPostId || headerPostId || bodyPostId;

    if (specifiedId) {
      const cleanId = String(specifiedId).replace(/[^a-zA-Z0-9_\-]/g, '_');
      cb(null, `${cleanId}${ext}`);
    } else if (cleanBase && cleanBase.length > 4 && cleanBase.includes('.')) {
      cb(null, cleanBase);
    } else {
      const safeName = `${file.fieldname}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}${ext}`;
      cb(null, safeName);
    }
  },
});

const upload = multer({
  storage: storageEngine,
  limits: {
    fileSize: 105 * 1024 * 1024, // 105 MB max to support up to 100MB videos
  },
});

// API endpoint to upload media permanently
app.post('/api/media/upload', upload.single('media'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No media file uploaded' });
      return;
    }

    const ownerIdRaw =
      (typeof req.headers['x-owner-id'] === 'string' ? req.headers['x-owner-id'] : '') ||
      (req.body && typeof req.body.ownerId === 'string' ? req.body.ownerId : '');
    const ownerId = ownerIdRaw.trim();
    if (ownerId) {
      try {
        fs.writeFileSync(
          `${req.file.path}.meta.json`,
          JSON.stringify({ ownerId, filename: req.file.filename, createdAt: Date.now() }),
          'utf8'
        );
      } catch {}
    }

    const rawForwardedProto = typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : '';
    const rawForwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';

    const host = rawForwardedHost || req.get('host') || `localhost:${PORT}`;
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
    const protocol = rawForwardedProto || req.protocol || 'http';
    const relativeUrl = `/api/media/${req.file.filename}`;

    let absoluteUrl = `${protocol}://${host}${relativeUrl}`;
    if (isLocalHost && rawOrigin && (rawOrigin.startsWith('https://') || rawOrigin.startsWith('http://'))) {
      absoluteUrl = `${rawOrigin.replace(/\/$/, '')}${relativeUrl}`;
    }

    res.json({
      success: true,
      filename: req.file.filename,
      relativeUrl,
      url: absoluteUrl,
      size: req.file.size,
      mimetype: req.file.mimetype,
    });
  } catch (err: any) {
    console.error('[Server] Upload error:', err);
    res.status(500).json({ error: err?.message || 'Failed to upload media' });
  }
});

// Shared handler for GET & HEAD /api/media/:filename with full HTTP 206 Byte Range support
const handleStreamMedia = (req: express.Request, res: express.Response) => {
  try {
    const rawFilename = path.basename(req.params.filename || '');
    if (!rawFilename) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    let filePath = path.resolve(UPLOADS_DIR, rawFilename);

    // If exact file does not exist, look for any matching media file in uploads directory by base ID
    if (!fs.existsSync(filePath)) {
      const baseNameWithoutExt = rawFilename.replace(/\.[^/.]+$/, '');
      const cleanId = baseNameWithoutExt.replace(/^reel-/i, '').replace(/^post-/i, '');
      try {
        const files = fs.readdirSync(UPLOADS_DIR);
        const match = files.find((f) => {
          if (f.endsWith('.meta.json')) return false;
          const fClean = f.replace(/\.[^/.]+$/, '');
          return (
            f === rawFilename ||
            fClean === baseNameWithoutExt ||
            (cleanId.length > 3 && (fClean === cleanId || fClean === `post-${cleanId}` || fClean === `reel-${cleanId}` || fClean.includes(cleanId)))
          );
        });
        if (match) {
          filePath = path.resolve(UPLOADS_DIR, match);
        }
      } catch {}
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media file not found on server' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    if (fileSize <= 0) {
      res.status(404).json({ error: 'Media file is empty' });
      return;
    }

    const range = req.headers.range;
    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.m4v': 'video/mp4',
      '.3gp': 'video/3gpp',
      '.mkv': 'video/x-matroska',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    const commonHeaders: Record<string, string | number> = {
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };

    if (req.method === 'HEAD') {
      res.writeHead(200, {
        ...commonHeaders,
        'Content-Length': fileSize,
      });
      res.end();
      return;
    }

    // Handle HTTP Byte Range requests for seekable video playback across Chrome, Safari, iOS & Android
    if (range && typeof range === 'string' && range.startsWith('bytes=')) {
      const parts = range.replace(/bytes=/, '').split('-');
      let start = parts[0] ? parseInt(parts[0], 10) : 0;
      let end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

      // Handle suffix byte range e.g. bytes=-500
      if (!parts[0] && parts[1]) {
        const suffixLen = parseInt(parts[1], 10);
        if (!isNaN(suffixLen) && suffixLen > 0) {
          start = Math.max(0, fileSize - suffixLen);
          end = fileSize - 1;
        }
      }

      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= fileSize) end = fileSize - 1;

      if (start >= fileSize || start > end) {
        res.writeHead(416, {
          ...commonHeaders,
          'Content-Range': `bytes */${fileSize}`,
        });
        res.end();
        return;
      }

      const chunksize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      file.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        }
      });
      res.writeHead(206, {
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunksize,
      });
      file.pipe(res);
    } else {
      const file = fs.createReadStream(filePath);
      file.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        }
      });
      res.writeHead(200, {
        ...commonHeaders,
        'Content-Length': fileSize,
      });
      file.pipe(res);
    }
  } catch (err: any) {
    console.error('[Server] Streaming error:', err);
    if (!res.headersSent) {
      res.status(500).send('Streaming error');
    }
  }
};

app.get('/api/media/:filename', handleStreamMedia);
app.head('/api/media/:filename', handleStreamMedia);

// API endpoint to delete locally uploaded media files when a post/reel is deleted (owner-verified)
app.delete('/api/media/:postId', (req, res) => {
  try {
    const rawId = path.basename(req.params.postId || '').replace(/\.[^/.]+$/, '');
    const cleanId = rawId.replace(/^(?:reel|post)-/i, '').trim();
    if (!cleanId && !rawId) {
      res.json({ success: true, deletedCount: 0 });
      return;
    }

    const requesterOwnerId = String(
      (typeof req.headers['x-owner-id'] === 'string' ? req.headers['x-owner-id'] : '') ||
        (typeof req.query?.ownerId === 'string' ? req.query.ownerId : '')
    )
      .trim()
      .toLowerCase();

    let deletedCount = 0;
    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      const candidates = new Set([rawId, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`].filter(Boolean));
      for (const file of files) {
        if (file.endsWith('.meta.json')) continue;
        const base = file.replace(/\.[^/.]+$/, '');
        const baseClean = base.replace(/^(?:reel|post)-/i, '');
        if (candidates.has(base) || (cleanId.length > 4 && baseClean === cleanId)) {
          const filePath = path.resolve(UPLOADS_DIR, file);
          const metaPath = `${filePath}.meta.json`;
          if (fs.existsSync(metaPath)) {
            try {
              const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
              const storedOwnerId = String(meta?.ownerId || '').trim().toLowerCase();
              if (storedOwnerId && storedOwnerId !== requesterOwnerId) {
                res.status(403).json({
                  success: false,
                  error: 'Forbidden: Only the video owner can delete this media.',
                });
                return;
              }
            } catch {}
          }
          try {
            fs.unlinkSync(filePath);
            deletedCount += 1;
          } catch {}
          if (fs.existsSync(metaPath)) {
            try {
              fs.unlinkSync(metaPath);
            } catch {}
          }
        }
      }
    }

    res.json({ success: true, deletedCount });
  } catch (err: any) {
    console.error('[Server] Delete media error:', err);
    res.status(500).json({ error: err?.message || 'Failed to delete media' });
  }
});

// Service Worker Route with Service-Worker-Allowed and no-cache headers
app.get('/sw.js', (_req, res) => {
  const publicSw = path.resolve(__dirname, 'public', 'sw.js');
  const distSw = path.resolve(__dirname, 'dist', 'sw.js');
  const swPath = fs.existsSync(publicSw) ? publicSw : (fs.existsSync(distSw) ? distSw : '');

  if (swPath) {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(swPath);
  } else {
    res.status(404).send('Service worker not found');
  }
});

// Web Manifest Route with proper MIME type
app.get(['/manifest.json', '/manifest.webmanifest', '/site.webmanifest'], (req, res) => {
  const filename = req.path.includes('site.webmanifest')
    ? 'site.webmanifest'
    : req.path.includes('webmanifest')
    ? 'manifest.webmanifest'
    : 'manifest.json';
  const publicManifest = path.resolve(__dirname, 'public', filename);
  const distManifest = path.resolve(__dirname, 'dist', filename);
  const manifestPath = fs.existsSync(publicManifest) ? publicManifest : (fs.existsSync(distManifest) ? distManifest : '');

  if (manifestPath) {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(manifestPath);
  } else {
    res.status(404).send('Manifest not found');
  }
});

// Serve public directory directly for static assets (logo, favicon, icons, etc.)
app.use(express.static(path.resolve(__dirname, 'public'), {
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.ico') || filePath.endsWith('.png') || filePath.endsWith('.svg')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
}));

// Mount Vite or serve static dist in production
async function startServer() {
  // Start listening immediately so dev server port readiness checks succeed without waiting for Vite cold-start
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Jhalak Reels server running on http://0.0.0.0:${PORT}`);
  });
  httpServer.on('error', (err) => {
    console.error(`[Server] Failed to bind port ${PORT}:`, err);
    process.exit(1);
  });

  if (!isProd) {
    let viteMiddlewares: express.RequestHandler | null = null;
    let viteInitError: unknown = null;
    const vitePromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: false,
        },
        appType: 'spa',
      });
      viteMiddlewares = vite.middlewares;
      return vite.middlewares;
    })().catch((err) => {
      viteInitError = err;
      console.error('[Server] Vite initialization failed:', err);
      return null;
    });

    app.use(async (req, res, next) => {
      if (viteMiddlewares) {
        viteMiddlewares(req, res, next);
        return;
      }
      const mw = await vitePromise;
      if (mw) {
        mw(req, res, next);
      } else {
        next(viteInitError || new Error('Vite dev server failed to initialize'));
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
