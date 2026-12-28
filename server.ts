import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { supabaseAdmin, isSupabaseAdminConfigured, SUPABASE_ADMIN_URL } from './src/lib/supabase-admin.ts';
import {
  ALLOWED_AUDIO_MIME_TO_EXT,
  EXT_TO_CANONICAL_MIME,
  detectAudioFormatFromBytes,
  parseAudioDurationFromBytes,
  type VerifiedAudioExt,
} from './src/utils/audioBinaryValidation.ts';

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
  const isAudioAuthRoute = req.path.startsWith('/api/supabase/audio');
  if (isAudioAuthRoute) {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
    const host = forwardedHost || req.get('host') || '';
    if (reqOrigin && host) {
      try {
        const originHost = new URL(reqOrigin).host;
        if (originHost === host) {
          res.header('Access-Control-Allow-Origin', reqOrigin);
          res.header('Vary', 'Origin');
        }
      } catch {}
    }
  } else {
    res.header('Access-Control-Allow-Origin', '*');
  }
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
const ADMIN_AUDIO_EMAIL = 'brijmohan83097@gmail.com';
const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const MIN_AUDIO_DURATION_SEC = 1;
const USER_MAX_AUDIO_DURATION_SEC = 120; // 2 minutes
const ADMIN_MAX_AUDIO_DURATION_SEC = 240; // 4 minutes
const ALLOWED_AUDIO_LANGUAGES = new Set([
  'Original',
  'Hindi',
  'Bhojpuri',
  'Punjabi',
  'Folk & Dholak',
  'Acoustic',
  'Lofi Beats',
  'Cinematic',
]);

function escapeRegexSafe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

app.get('/api/supabase/health', (_req, res) => {
  res.json({
    ok: true,
    provider: 'supabase',
    url: SUPABASE_ADMIN_URL,
    anonConfigured: Boolean(process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY']),
    serviceRoleConfigured: isSupabaseAdminConfigured,
  });
});

const audioMemoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_SIZE_BYTES,
  },
});

app.post('/api/supabase/audio/upload', async (req, res) => {
  const reqContentType = String(req.headers['content-type'] || '').toLowerCase();

  // Mode A: JSON storage-verification flow (supports up to 25 MB on Vercel & Express)
  if (reqContentType.includes('application/json')) {
    try {
      if (!supabaseAdmin) {
        res.status(503).json({
          error: 'Server upload verification is not configured (SUPABASE_SERVICE_ROLE_KEY missing).',
          code: 'SERVER_KEY_MISSING',
        });
        return;
      }

      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Please sign in to upload audio tracks.' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);
      if (authError || !userData?.user) {
        res.status(401).json({ error: 'Your sign-in session is invalid or expired.' });
        return;
      }

      const user = userData.user;
      const uploaderEmail = String(user.email || '').trim().toLowerCase();
      const isAdmin = uploaderEmail === ADMIN_AUDIO_EMAIL;
      const maxDurationSec = isAdmin ? ADMIN_MAX_AUDIO_DURATION_SEC : USER_MAX_AUDIO_DURATION_SEC;

      const previewTested = req.body?.previewTested === true || String(req.body?.previewTested || '').toLowerCase() === 'true';
      const rightsConfirmed = req.body?.rightsConfirmed === true || String(req.body?.rightsConfirmed || '').toLowerCase() === 'true';
      if (!previewTested) {
        res.status(400).json({ error: 'Please listen to and test your audio preview before publishing.' });
        return;
      }
      if (!rightsConfirmed) {
        res.status(400).json({ error: 'Please confirm you own or have rights/license to publish this audio.' });
        return;
      }

      const storagePath = String(req.body?.storagePath || '').trim();
      const pathPattern = new RegExp(`^audio/${escapeRegexSafe(user.id)}/(aud_[a-zA-Z0-9_-]+)\\.(mp3|wav|m4a|ogg|webm)$`);
      const match = storagePath.match(pathPattern);
      if (!match) {
        res.status(400).json({ error: 'Invalid storage path for this authenticated user.' });
        return;
      }

      const trackId = match[1];
      const claimedExt = match[2] as VerifiedAudioExt;
      const claimedMime = String(req.body?.mimeType || '').split(';')[0].trim().toLowerCase();
      const removeRejected = async () => {
        try {
          await supabaseAdmin!.storage.from('media').remove([storagePath]);
        } catch {}
      };

      const { data: blob, error: dlErr } = await supabaseAdmin.storage.from('media').download(storagePath);
      if (dlErr || !blob) {
        res.status(404).json({ error: 'Uploaded audio file was not found in Supabase Storage.' });
        return;
      }
      if (blob.size <= 0) {
        await removeRejected();
        res.status(400).json({ error: 'Uploaded audio file is empty.' });
        return;
      }
      if (blob.size > MAX_AUDIO_SIZE_BYTES) {
        await removeRejected();
        res.status(413).json({ error: 'Audio file exceeds the 25 MB limit.' });
        return;
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());
      const detectedExt = detectAudioFormatFromBytes(bytes);
      const mimeExt = ALLOWED_AUDIO_MIME_TO_EXT[claimedMime];
      if (!detectedExt) {
        await removeRejected();
        res.status(400).json({ error: 'Invalid or corrupted audio file. Please upload a real MP3, WAV, M4A, OGG, or WebM audio file.' });
        return;
      }
      if (detectedExt !== claimedExt || (mimeExt && mimeExt !== detectedExt)) {
        await removeRejected();
        res.status(400).json({ error: 'Audio file content does not match its declared extension/format.' });
        return;
      }

      const serverDuration = parseAudioDurationFromBytes(bytes, detectedExt);
      const clientDurationRaw = Number(req.body?.durationSeconds || 0);
      const clientDuration = Number.isFinite(clientDurationRaw) && clientDurationRaw > 0 ? clientDurationRaw : 0;
      const effectiveDuration =
        serverDuration > 0
          ? detectedExt === 'mp3'
            ? serverDuration
            : Math.max(serverDuration, clientDuration)
          : clientDuration;

      if (!Number.isFinite(effectiveDuration) || effectiveDuration < MIN_AUDIO_DURATION_SEC) {
        await removeRejected();
        res.status(400).json({ error: 'Could not verify audio duration. Please upload a valid audio file of at least 1 second.' });
        return;
      }
      if (effectiveDuration > maxDurationSec + 0.75) {
        await removeRejected();
        const rounded = `${Math.floor(effectiveDuration / 60)}:${String(Math.round(effectiveDuration % 60)).padStart(2, '0')}`;
        res.status(isAdmin ? 400 : 403).json({
          error: isAdmin
            ? `Audio is too long (${rounded}). Admin uploads can be up to 4:00 (240s).`
            : `Audio is too long (${rounded}). Users can upload up to 2:00 (120s) only. 3–4 minute MP3 tracks are admin-only.`,
        });
        return;
      }

      const clampedDuration = Math.min(maxDurationSec, Number(effectiveDuration.toFixed(2)));
      const cleanTitle = String(req.body?.title || 'Original Audio').trim().slice(0, 140) || 'Original Audio';
      const requestedLanguage = String(req.body?.language || 'Original').trim();
      const language = ALLOWED_AUDIO_LANGUAGES.has(requestedLanguage) ? requestedLanguage : 'Original';
      const artist = isAdmin
        ? 'Jhalak Official Audio'
        : String(user.user_metadata?.full_name || user.user_metadata?.name || 'Creator Audio').trim().slice(0, 80) || 'Creator Audio';
      const canonicalMime = EXT_TO_CANONICAL_MIME[detectedExt];
      const status = isAdmin ? 'approved' : 'pending_review';
      const { data: urlData } = supabaseAdmin.storage.from('media').getPublicUrl(storagePath);

      const { data: insertedRow, error: dbErr } = await supabaseAdmin
        .from('audio_tracks')
        .insert({
          id: trackId,
          title: cleanTitle,
          artist,
          language,
          storage_path: storagePath,
          audio_url: urlData.publicUrl,
          mime_type: canonicalMime,
          ext: detectedExt,
          size_bytes: blob.size,
          duration_seconds: clampedDuration,
          rights_confirmed: true,
          preview_tested: true,
          is_admin_upload: isAdmin,
          status,
          uploaded_by: user.id,
          uploader_email: uploaderEmail,
        })
        .select('id, title, artist, language, storage_path, audio_url, mime_type, ext, size_bytes, duration_seconds, rights_confirmed, preview_tested, is_admin_upload, status, created_at')
        .single();

      if (dbErr) {
        await removeRejected();
        const msg = dbErr.message || 'Failed to record audio track.';
        const isMissingTable =
          dbErr.code === '42P01' ||
          (msg.toLowerCase().includes('audio_tracks') && msg.toLowerCase().includes('does not exist'));
        res.status(isMissingTable ? 503 : 400).json({
          error: isMissingTable
            ? 'Database table public.audio_tracks is not set up yet. Please run the updated supabase/schema.sql in Supabase SQL Editor.'
            : msg,
          code: isMissingTable ? 'TABLE_MISSING' : dbErr.code,
        });
        return;
      }

      res.status(201).json({
        success: true,
        status,
        durationVerifiedBy: serverDuration > 0 ? 'server' : 'client',
        track: insertedRow,
      });
    } catch (err: any) {
      console.error('[Server] Audio verify error:', err);
      res.status(500).json({ error: err?.message || 'Failed to verify audio track.' });
    }
    return;
  }

  // Mode B: Multipart direct binary upload (Express/Node up to 25 MB)
  audioMemoryUpload.single('audio')(req, res, async (multerErr: any) => {
    try {
      if (multerErr) {
        if (multerErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Audio file is too large. Maximum allowed size is 25 MB.',
          });
          return;
        }
        res.status(400).json({ error: multerErr.message || 'Invalid audio upload request.' });
        return;
      }

      if (!supabaseAdmin) {
        res.status(503).json({
          error: 'Server upload storage is not configured (SUPABASE_SERVICE_ROLE_KEY missing).',
          code: 'SERVER_KEY_MISSING',
        });
        return;
      }

      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Please sign in to upload audio tracks.' });
        return;
      }

      const token = authHeader.slice('Bearer '.length).trim();
      const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);
      if (authError || !userData?.user) {
        res.status(401).json({ error: 'Your sign-in session is invalid or expired.' });
        return;
      }

      const uploaderEmail = String(userData.user.email || '').trim().toLowerCase();
      const isAdmin = uploaderEmail === ADMIN_AUDIO_EMAIL;
      const maxDurationSec = isAdmin ? ADMIN_MAX_AUDIO_DURATION_SEC : USER_MAX_AUDIO_DURATION_SEC;

      const rightsConfirmed = String(req.body?.rightsConfirmed || '').toLowerCase() === 'true';
      const previewTested = String(req.body?.previewTested || '').toLowerCase() === 'true';
      if (!previewTested) {
        res.status(400).json({
          error: 'Please listen to and test your audio preview before publishing.',
        });
        return;
      }
      if (!rightsConfirmed) {
        res.status(400).json({
          error: 'Please confirm you own or have rights/license to publish this audio.',
        });
        return;
      }

      if (!req.file || req.file.size <= 0) {
        res.status(400).json({ error: 'Please choose a valid non-empty audio file.' });
        return;
      }
      if (req.file.size > MAX_AUDIO_SIZE_BYTES) {
        res.status(413).json({ error: 'Audio file exceeds the 25 MB limit.' });
        return;
      }

      const bytes = new Uint8Array(
        req.file.buffer.buffer,
        req.file.buffer.byteOffset,
        req.file.buffer.byteLength
      );
      const rawExt = path.extname(req.file.originalname || '').replace('.', '').toLowerCase();
      const baseMime = String(req.file.mimetype || '').split(';')[0].trim().toLowerCase();
      const mimeExt = ALLOWED_AUDIO_MIME_TO_EXT[baseMime];
      const detectedExt = detectAudioFormatFromBytes(bytes);

      if (!detectedExt) {
        res.status(400).json({
          error: 'Invalid or corrupted audio file. Please upload a real MP3, WAV, M4A, OGG, or WebM audio file.',
        });
        return;
      }
      if (!mimeExt && !['mp3', 'wav', 'm4a', 'ogg', 'webm'].includes(rawExt)) {
        res.status(400).json({
          error: 'Unsupported audio format. Allowed formats: MP3, WAV, M4A, OGG, or WebM.',
        });
        return;
      }
      if (mimeExt && mimeExt !== detectedExt) {
        res.status(400).json({
          error: `Audio file content does not match the declared format (${baseMime}).`,
        });
        return;
      }

      const serverDuration = parseAudioDurationFromBytes(bytes, detectedExt);
      const clientDurationRaw = Number(req.body?.durationSeconds || 0);
      const clientDuration = Number.isFinite(clientDurationRaw) && clientDurationRaw > 0 ? clientDurationRaw : 0;

      const effectiveDuration =
        serverDuration > 0
          ? detectedExt === 'mp3'
            ? serverDuration
            : Math.max(serverDuration, clientDuration)
          : clientDuration;

      if (!Number.isFinite(effectiveDuration) || effectiveDuration < MIN_AUDIO_DURATION_SEC) {
        res.status(400).json({
          error: 'Could not verify audio duration. Please upload a valid audio file of at least 1 second.',
        });
        return;
      }
      if (effectiveDuration > maxDurationSec + 0.75) {
        const rounded = `${Math.floor(effectiveDuration / 60)}:${String(Math.round(effectiveDuration % 60)).padStart(2, '0')}`;
        res.status(isAdmin ? 400 : 403).json({
          error: isAdmin
            ? `Audio is too long (${rounded}). Admin uploads can be up to 4:00 (240s).`
            : `Audio is too long (${rounded}). Users can upload up to 2:00 (120s) only. 3–4 minute MP3 tracks are admin-only.`,
        });
        return;
      }

      const clampedDuration = Math.min(maxDurationSec, Number(effectiveDuration.toFixed(2)));
      const cleanTitle = String(req.body?.title || path.basename(req.file.originalname || 'Original Audio', path.extname(req.file.originalname || '')))
        .trim()
        .slice(0, 140) || 'Original Audio';
      const requestedLanguage = String(req.body?.language || 'Original').trim();
      const language = ALLOWED_AUDIO_LANGUAGES.has(requestedLanguage) ? requestedLanguage : 'Original';
      const artist = isAdmin
        ? 'Jhalak Official Audio'
        : String(userData.user.user_metadata?.full_name || userData.user.user_metadata?.name || 'Creator Audio').trim().slice(0, 80) || 'Creator Audio';

      const trackId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = `audio/${userData.user.id}/${trackId}.${detectedExt}`;
      const canonicalMime = EXT_TO_CANONICAL_MIME[detectedExt];
      const status = isAdmin ? 'approved' : 'pending_review';

      const { error: uploadErr } = await supabaseAdmin.storage
        .from('media')
        .upload(storagePath, req.file.buffer, {
          contentType: canonicalMime,
          upsert: false,
        });

      if (uploadErr) {
        res.status(500).json({ error: uploadErr.message || 'Failed to save audio file to storage.' });
        return;
      }

      const { data: urlData } = supabaseAdmin.storage.from('media').getPublicUrl(storagePath);
      const audioUrl = urlData.publicUrl;

      const { data: insertedRow, error: dbErr } = await supabaseAdmin
        .from('audio_tracks')
        .insert({
          id: trackId,
          title: cleanTitle,
          artist,
          language,
          storage_path: storagePath,
          audio_url: audioUrl,
          mime_type: canonicalMime,
          ext: detectedExt,
          size_bytes: req.file.size,
          duration_seconds: clampedDuration,
          rights_confirmed: true,
          preview_tested: true,
          is_admin_upload: isAdmin,
          status,
          uploaded_by: userData.user.id,
          uploader_email: uploaderEmail,
        })
        .select('id, title, artist, language, storage_path, audio_url, mime_type, ext, size_bytes, duration_seconds, rights_confirmed, preview_tested, is_admin_upload, status, created_at')
        .single();

      if (dbErr) {
        try {
          await supabaseAdmin.storage.from('media').remove([storagePath]);
        } catch {}
        const msg = dbErr.message || 'Failed to record audio track.';
        const isMissingTable =
          dbErr.code === '42P01' ||
          (msg.toLowerCase().includes('audio_tracks') && msg.toLowerCase().includes('does not exist'));
        res.status(isMissingTable ? 503 : 400).json({
          error: isMissingTable
            ? 'Database table public.audio_tracks is not set up yet. Please run the updated supabase/schema.sql in Supabase SQL Editor.'
            : msg,
          code: isMissingTable ? 'TABLE_MISSING' : dbErr.code,
        });
        return;
      }

      res.status(201).json({
        success: true,
        status,
        durationVerifiedBy: serverDuration > 0 ? 'server' : 'client',
        track: insertedRow,
      });
    } catch (err: any) {
      console.error('[Server] Audio upload error:', err);
      res.status(500).json({ error: err?.message || 'Failed to upload audio track.' });
    }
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

    const allowedFolders = new Set(['reels', 'photos', 'thumbnails', 'stories', 'avatars', 'banners', 'audio']);
    const rawFolder = String(req.body?.folder || req.query?.folder || 'reels')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    const folder = allowedFolders.has(rawFolder) ? rawFolder : 'reels';

    if (folder === 'audio') {
      res.status(400).json({
        error: 'Direct audio uploads must use /api/supabase/audio/upload for verification.',
      });
      return;
    }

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

    const baseMime = String(req.file.mimetype || '').split(';')[0].trim().toLowerCase();
    const isImage = baseMime in allowedImageMimes;
    const isVideo = baseMime in allowedVideoMimes;

    if (!isImage && !isVideo) {
      res.status(400).json({ error: 'Unsupported media file type.' });
      return;
    }
    if ((folder === 'photos' || folder === 'thumbnails' || folder === 'avatars' || folder === 'banners') && !isImage) {
      res.status(400).json({ error: 'Image folder accepts only JPG, PNG, WebP, or GIF files.' });
      return;
    }
    if (folder === 'reels' && !isVideo) {
      res.status(400).json({ error: 'Reels folder accepts only supported video formats.' });
      return;
    }

    const maxBytes = isVideo
      ? 105 * 1024 * 1024
      : folder === 'avatars' || folder === 'thumbnails' || folder === 'banners'
      ? 10 * 1024 * 1024
      : 15 * 1024 * 1024;
    if (req.file.size > maxBytes) {
      res.status(413).json({
        error: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
      });
      return;
    }

    const safeExt = isVideo ? allowedVideoMimes[baseMime] : allowedImageMimes[baseMime];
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
