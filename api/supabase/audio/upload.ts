import { createClient } from '@supabase/supabase-js';
import {
  ALLOWED_AUDIO_MIME_TO_EXT,
  EXT_TO_CANONICAL_MIME,
  detectAudioFormatFromBytes,
  parseAudioDurationFromBytes,
  type VerifiedAudioExt,
} from '../../../src/utils/audioBinaryValidation.ts';

const SUPABASE_URL =
  process.env['NEXT_PUBLIC_SUPABASE_URL'] ||
  process.env['VITE_SUPABASE_URL'] ||
  'https://giknffyesvkxszcktwsh.supabase.co';

const ADMIN_AUDIO_EMAIL = 'brijmohan83097@gmail.com';
const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const MIN_AUDIO_DURATION_SEC = 1;
const USER_MAX_AUDIO_DURATION_SEC = 120; // 2 minutes
const ADMIN_MAX_AUDIO_DURATION_SEC = 240; // 4 minutes
const STORAGE_BUCKET = 'media';

const ALLOWED_LANGUAGES = new Set([
  'Original',
  'Hindi',
  'Bhojpuri',
  'Punjabi',
  'Folk & Dholak',
  'Acoustic',
  'Lofi Beats',
  'Cinematic',
]);

function applySameOriginCors(req: any, res: any): void {
  const reqOrigin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  const forwardedHost =
    typeof req.headers?.['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const host = forwardedHost || (typeof req.headers?.host === 'string' ? req.headers.host : '');
  if (reqOrigin && host) {
    try {
      if (new URL(reqOrigin).host === host) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {}
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept, Authorization');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function readJsonBody(req: any): Promise<Record<string, any>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export default async function handler(req: any, res: any) {
  applySameOriginCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  const serviceRoleKey = process.env['SUPABASE_SERVICE_ROLE_KEY'] || '';
  if (!serviceRoleKey) {
    res.status(503).json({
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on this Vercel deployment.',
      code: 'SERVER_KEY_MISSING',
    });
    return;
  }

  const supabaseAdmin = createClient(SUPABASE_URL, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  try {
    const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
    if (!authHeader.startsWith('Bearer ')) {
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

    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      res.status(415).json({
        error: 'Send JSON storage verification payload (upload file directly to Supabase Storage first for up to 25 MB support).',
      });
      return;
    }

    const body = await readJsonBody(req);
    const previewTested = body.previewTested === true || String(body.previewTested).toLowerCase() === 'true';
    const rightsConfirmed = body.rightsConfirmed === true || String(body.rightsConfirmed).toLowerCase() === 'true';

    if (!previewTested) {
      res.status(400).json({ error: 'Please listen to and test your audio preview before publishing.' });
      return;
    }
    if (!rightsConfirmed) {
      res.status(400).json({ error: 'Please confirm you own or have rights/license to publish this audio.' });
      return;
    }

    const storagePath = String(body.storagePath || '').trim();
    const pathPattern = new RegExp(`^audio/${escapeRegex(user.id)}/(aud_[a-zA-Z0-9_-]+)\\.(mp3|wav|m4a|ogg|webm)$`);
    const pathMatch = storagePath.match(pathPattern);
    if (!pathMatch) {
      res.status(400).json({ error: 'Invalid storage path for this authenticated user.' });
      return;
    }

    const trackId = pathMatch[1];
    const claimedExt = pathMatch[2] as VerifiedAudioExt;
    const claimedMime = String(body.mimeType || '').split(';')[0].trim().toLowerCase();

    // Helper to clean up rejected objects from Supabase Storage
    const removeRejectedObject = async () => {
      try {
        await supabaseAdmin.storage.from(STORAGE_BUCKET).remove([storagePath]);
      } catch {}
    };

    // Download object bytes from Supabase Storage to verify real size, magic bytes & MP3/WAV/M4A duration
    const { data: blob, error: dlErr } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .download(storagePath);

    if (dlErr || !blob) {
      res.status(404).json({
        error: 'Uploaded audio file was not found in Supabase Storage. Please try again.',
      });
      return;
    }

    const fileSize = blob.size;
    if (fileSize <= 0) {
      await removeRejectedObject();
      res.status(400).json({ error: 'Uploaded audio file is empty.' });
      return;
    }
    if (fileSize > MAX_AUDIO_SIZE_BYTES) {
      await removeRejectedObject();
      res.status(413).json({ error: 'Audio file exceeds the 25 MB limit.' });
      return;
    }

    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const detectedExt = detectAudioFormatFromBytes(bytes);

    if (!detectedExt) {
      await removeRejectedObject();
      res.status(400).json({
        error: 'Invalid or corrupted audio file. Please upload a real MP3, WAV, M4A, OGG, or WebM audio file.',
      });
      return;
    }

    const mimeExt = ALLOWED_AUDIO_MIME_TO_EXT[claimedMime];
    if (detectedExt !== claimedExt || (mimeExt && mimeExt !== detectedExt)) {
      await removeRejectedObject();
      res.status(400).json({
        error: 'Audio file content does not match its declared extension/format.',
      });
      return;
    }

    const serverDuration = parseAudioDurationFromBytes(bytes, detectedExt);
    const clientDurationRaw = Number(body.durationSeconds || 0);
    const clientDuration =
      Number.isFinite(clientDurationRaw) && clientDurationRaw > 0 ? clientDurationRaw : 0;

    const effectiveDuration =
      serverDuration > 0
        ? detectedExt === 'mp3'
          ? serverDuration
          : Math.max(serverDuration, clientDuration)
        : clientDuration;

    if (!Number.isFinite(effectiveDuration) || effectiveDuration < MIN_AUDIO_DURATION_SEC) {
      await removeRejectedObject();
      res.status(400).json({
        error: 'Could not verify audio duration. Please upload a valid audio file of at least 1 second.',
      });
      return;
    }

    if (effectiveDuration > maxDurationSec + 0.75) {
      await removeRejectedObject();
      const rounded = `${Math.floor(effectiveDuration / 60)}:${String(Math.round(effectiveDuration % 60)).padStart(2, '0')}`;
      res.status(isAdmin ? 400 : 403).json({
        error: isAdmin
          ? `Audio is too long (${rounded}). Admin uploads can be up to 4:00 (240s).`
          : `Audio is too long (${rounded}). Users can upload up to 2:00 (120s) only. 3–4 minute MP3 tracks are admin-only.`,
      });
      return;
    }

    const clampedDuration = Math.min(maxDurationSec, Number(effectiveDuration.toFixed(2)));
    const cleanTitle = String(body.title || 'Original Audio').trim().slice(0, 140) || 'Original Audio';
    const requestedLang = String(body.language || 'Original').trim();
    const language = ALLOWED_LANGUAGES.has(requestedLang) ? requestedLang : 'Original';
    const artist = isAdmin
      ? 'Jhalak Official Audio'
      : String(user.user_metadata?.full_name || user.user_metadata?.name || 'Creator Audio')
          .trim()
          .slice(0, 80) || 'Creator Audio';

    const canonicalMime = EXT_TO_CANONICAL_MIME[detectedExt];
    const status = isAdmin ? 'approved' : 'pending_review';
    const { data: urlData } = supabaseAdmin.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);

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
        size_bytes: fileSize,
        duration_seconds: clampedDuration,
        rights_confirmed: true,
        preview_tested: true,
        is_admin_upload: isAdmin,
        status,
        uploaded_by: user.id,
        uploader_email: uploaderEmail,
      })
      .select(
        'id, title, artist, language, storage_path, audio_url, mime_type, ext, size_bytes, duration_seconds, rights_confirmed, preview_tested, is_admin_upload, status, created_at'
      )
      .single();

    if (dbErr) {
      await removeRejectedObject();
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
    console.error('[Vercel Audio Upload] Error:', err);
    res.status(500).json({ error: err?.message || 'Failed to verify and publish audio track.' });
  }
}
