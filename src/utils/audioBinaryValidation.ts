/**
 * Shared pure-TypeScript binary audio validator & duration parser.
 * Uses only Uint8Array / DataView so it runs identically in browsers, Express/Node, and Vercel Serverless.
 */

export type VerifiedAudioExt = 'mp3' | 'wav' | 'm4a' | 'ogg' | 'webm';

export const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, VerifiedAudioExt> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

export const EXT_TO_CANONICAL_MIME: Record<VerifiedAudioExt, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
};

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  if (start < 0 || end > bytes.length || end <= start) return '';
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUInt32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function getId3v2Size(bytes: Uint8Array): number {
  if (bytes.length < 10) return 0;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0; // "ID3"
  const flags = bytes[5];
  const size =
    ((bytes[6] & 0x7f) << 21) |
    ((bytes[7] & 0x7f) << 14) |
    ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);
  const footerSize = (flags & 0x10) !== 0 ? 10 : 0;
  return Math.min(bytes.length, 10 + size + footerSize);
}

function isValidMpegFrameHeader(bytes: Uint8Array, offset: number) {
  const empty = {
    valid: false,
    frameLength: 0,
    samplesPerFrame: 0,
    sampleRate: 0,
    mpegVersion: 0,
    layer: 0,
    channelMode: 0,
  };
  if (offset + 4 > bytes.length) return empty;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return empty;

  const versionBits = (b1 >> 3) & 0x03; // 00=2.5, 01=reserved, 10=2, 11=1
  const layerBits = (b1 >> 1) & 0x03; // 00=reserved, 01=III, 10=II, 11=I
  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  const padding = (b2 >> 1) & 0x01;
  const channelMode = (b3 >> 6) & 0x03;

  if (
    versionBits === 1 ||
    layerBits === 0 ||
    bitrateIdx === 0 ||
    bitrateIdx === 15 ||
    sampleRateIdx === 3
  ) {
    return empty;
  }

  const mpegVersion = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 25;
  const layer = layerBits === 3 ? 1 : layerBits === 2 ? 2 : 3;

  const sampleRates: Record<number, number[]> = {
    1: [44100, 48000, 32000],
    2: [22050, 24000, 16000],
    25: [11025, 12000, 8000],
  };
  const sampleRate = sampleRates[mpegVersion]?.[sampleRateIdx] || 0;
  if (!sampleRate) return empty;

  const bitratesV1L1 = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448];
  const bitratesV1L2 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384];
  const bitratesV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const bitratesV2L1 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256];
  const bitratesV2L23 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

  const bitrateKbps =
    mpegVersion === 1
      ? layer === 1
        ? bitratesV1L1[bitrateIdx]
        : layer === 2
        ? bitratesV1L2[bitrateIdx]
        : bitratesV1L3[bitrateIdx]
      : layer === 1
      ? bitratesV2L1[bitrateIdx]
      : bitratesV2L23[bitrateIdx];
  if (!bitrateKbps) return empty;

  let samplesPerFrame = 1152;
  let frameLength = 0;
  if (layer === 1) {
    samplesPerFrame = 384;
    frameLength = Math.floor((12 * bitrateKbps * 1000) / sampleRate + padding) * 4;
  } else if (layer === 2) {
    samplesPerFrame = 1152;
    frameLength = Math.floor((144 * bitrateKbps * 1000) / sampleRate + padding);
  } else {
    samplesPerFrame = mpegVersion === 1 ? 1152 : 576;
    const coeff = mpegVersion === 1 ? 144 : 72;
    frameLength = Math.floor((coeff * bitrateKbps * 1000) / sampleRate + padding);
  }

  if (frameLength < 24 || frameLength > 4096) return empty;
  return { valid: true, frameLength, samplesPerFrame, sampleRate, mpegVersion, layer, channelMode };
}

export function detectAudioFormatFromBytes(bytes: Uint8Array): VerifiedAudioExt | null {
  if (!bytes || bytes.length < 64) return null;
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WAVE') {
    return 'wav';
  }
  if (readAscii(bytes, 0, 4) === 'OggS') {
    return 'ogg';
  }
  if (readAscii(bytes, 4, 8) === 'ftyp') {
    return 'm4a';
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'webm';
  }
  const start = getId3v2Size(bytes);
  const scanLimit = Math.min(bytes.length - 4, start + 65536);
  for (let i = start; i < scanLimit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const first = isValidMpegFrameHeader(bytes, i);
      if (first.valid) {
        const nextPos = i + first.frameLength;
        if (nextPos + 4 >= bytes.length || isValidMpegFrameHeader(bytes, nextPos).valid) {
          return 'mp3';
        }
      }
    }
  }
  return null;
}

export function parseMp3DurationSeconds(bytes: Uint8Array): number {
  const start = getId3v2Size(bytes);
  const end =
    bytes.length >= 128 && readAscii(bytes, bytes.length - 128, bytes.length - 125) === 'TAG'
      ? bytes.length - 128
      : bytes.length;

  let firstOffset = -1;
  const scanLimit = Math.min(end - 4, start + 131072);
  for (let i = start; i < scanLimit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const hdr = isValidMpegFrameHeader(bytes, i);
      if (hdr.valid) {
        const nextPos = i + hdr.frameLength;
        if (nextPos + 4 >= end || isValidMpegFrameHeader(bytes, nextPos).valid) {
          firstOffset = i;
          break;
        }
      }
    }
  }
  if (firstOffset < 0) return 0;

  const firstHdr = isValidMpegFrameHeader(bytes, firstOffset);
  if (!firstHdr.valid) return 0;

  const sideInfoSize =
    firstHdr.mpegVersion === 1
      ? firstHdr.channelMode === 3
        ? 17
        : 32
      : firstHdr.channelMode === 3
      ? 9
      : 17;
  const xingOffset = firstOffset + 4 + sideInfoSize;
  if (xingOffset + 12 <= end) {
    const tag = readAscii(bytes, xingOffset, xingOffset + 4);
    if (tag === 'Xing' || tag === 'Info') {
      const flags = readUInt32BE(bytes, xingOffset + 4);
      if ((flags & 0x01) !== 0) {
        const totalFrames = readUInt32BE(bytes, xingOffset + 8);
        if (totalFrames > 0) {
          return (totalFrames * firstHdr.samplesPerFrame) / firstHdr.sampleRate;
        }
      }
    }
  }

  const vbriOffset = firstOffset + 36;
  if (vbriOffset + 18 <= end && readAscii(bytes, vbriOffset, vbriOffset + 4) === 'VBRI') {
    const totalFrames = readUInt32BE(bytes, vbriOffset + 14);
    if (totalFrames > 0) {
      return (totalFrames * firstHdr.samplesPerFrame) / firstHdr.sampleRate;
    }
  }

  let pos = firstOffset;
  let duration = 0;
  let frames = 0;
  while (pos + 4 <= end) {
    const hdr = isValidMpegFrameHeader(bytes, pos);
    if (!hdr.valid) {
      pos += 1;
      continue;
    }
    duration += hdr.samplesPerFrame / hdr.sampleRate;
    frames += 1;
    pos += hdr.frameLength;
  }
  return frames > 0 ? duration : 0;
}

export function parseWavDurationSeconds(bytes: Uint8Array): number {
  if (bytes.length < 44) return 0;
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, offset + 4);
    const chunkSize = readUInt32LE(bytes, offset + 4);
    if (chunkId === 'fmt ' && offset + 20 <= bytes.length) {
      byteRate = readUInt32LE(bytes, offset + 16);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return byteRate > 0 && dataSize > 0 ? dataSize / byteRate : 0;
}

export function parseM4aDurationSeconds(bytes: Uint8Array): number {
  const m = [0x6d, 0x76, 0x68, 0x64]; // "mvhd"
  let idx = -1;
  for (let i = 0; i <= bytes.length - 24; i++) {
    if (
      bytes[i] === m[0] &&
      bytes[i + 1] === m[1] &&
      bytes[i + 2] === m[2] &&
      bytes[i + 3] === m[3]
    ) {
      idx = i;
      break;
    }
  }
  if (idx < 0 || idx + 24 > bytes.length) return 0;
  const version = bytes[idx + 4];
  if (version === 0 && idx + 24 <= bytes.length) {
    const timescale = readUInt32BE(bytes, idx + 16);
    const duration = readUInt32BE(bytes, idx + 20);
    if (timescale > 0 && duration > 0) return duration / timescale;
  } else if (version === 1 && idx + 36 <= bytes.length) {
    const timescale = readUInt32BE(bytes, idx + 24);
    const high = readUInt32BE(bytes, idx + 28);
    const low = readUInt32BE(bytes, idx + 32);
    const duration = high * 4294967296 + low;
    if (timescale > 0 && duration > 0) return duration / timescale;
  }
  return 0;
}

export function parseAudioDurationFromBytes(bytes: Uint8Array, ext: VerifiedAudioExt): number {
  try {
    if (ext === 'mp3') return parseMp3DurationSeconds(bytes);
    if (ext === 'wav') return parseWavDurationSeconds(bytes);
    if (ext === 'm4a') return parseM4aDurationSeconds(bytes);
  } catch {}
  return 0;
}
