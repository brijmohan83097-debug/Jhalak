import hindiRomanticCover from '../assets/images/hindi_romantic_cover_1797497172530.jpg';
import hindiDanceCover from '../assets/images/hindi_dance_cover_1797497173932.jpg';
import bhojpuriFolkCover from '../assets/images/bhojpuri_folk_cover_1797497170855.jpg';
import bhojpuriDjCover from '../assets/images/bhojpuri_dj_cover_1797497171708.jpg';

export type TrackLanguage = 'Hindi' | 'Bhojpuri';

export interface SampleAudioTrack {
  id: string;
  title: string;
  artist: string;
  language: TrackLanguage;
  audioUrl: string;
  coverUrl: string;
  duration: string;
  category: string;
  tags: string[];
  notes: number[];
  tempo: number;
}

export const SAMPLE_COVER_ASSETS = {
  hindiRomantic: hindiRomanticCover,
  hindiDance: hindiDanceCover,
  bhojpuriFolk: bhojpuriFolkCover,
  bhojpuriDj: bhojpuriDjCover,
};

export const HINDI_BHOJPURI_SAMPLE_TRACKS: SampleAudioTrack[] = [
  // Hindi Sample Tracks
  {
    id: 'hi-kesariya-acoustic',
    title: 'Kesariya Acoustic Vibe',
    artist: 'Arijit & Pritam Studio',
    language: 'Hindi',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/03/10/audio_c35043a9d9.mp3?filename=happy-day-113985.mp3',
    coverUrl: hindiRomanticCover,
    duration: '0:30',
    category: 'Hindi',
    tags: ['hindi', 'romantic', 'acoustic', 'bollywood', 'reels'],
    notes: [392, 440, 493, 523, 587, 493, 440, 392, 440, 523],
    tempo: 108,
  },
  {
    id: 'hi-raat-ki-dhun',
    title: 'Raat Ki Dhun (Lofi)',
    artist: 'Mumbai Lofi Collective',
    language: 'Hindi',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
    coverUrl: hindiRomanticCover,
    duration: '0:30',
    category: 'Hindi',
    tags: ['hindi', 'lofi', 'chill', 'night', 'relax'],
    notes: [330, 392, 440, 493, 523, 493, 440, 392, 330],
    tempo: 92,
  },
  {
    id: 'hi-dil-se-beat',
    title: 'Dil Se Bollywood Beat',
    artist: 'Anirudh & Desi Bass',
    language: 'Hindi',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/01/18/audio_d0a13f69d2.mp3?filename=electronic-future-beats-117997.mp3',
    coverUrl: hindiDanceCover,
    duration: '0:30',
    category: 'Hindi',
    tags: ['hindi', 'dance', 'party', 'bollywood', 'beat'],
    notes: [523, 587, 659, 784, 659, 587, 523, 440, 523],
    tempo: 128,
  },
  {
    id: 'hi-sitar-flute-soul',
    title: 'Bansuri & Sitar Dawn',
    artist: 'Kashi Classical Ensemble',
    language: 'Hindi',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2021/08/04/audio_12b0c7443c.mp3?filename=meditation-flute-relax-6047.mp3',
    coverUrl: bhojpuriFolkCover,
    duration: '0:30',
    category: 'Hindi',
    tags: ['hindi', 'flute', 'sitar', 'classical', 'peaceful'],
    notes: [330, 392, 440, 523, 659, 587, 523, 440, 392, 330],
    tempo: 96,
  },
  {
    id: 'hi-safar-cinematic',
    title: 'Safar Cinematic Horizon',
    artist: 'Himalaya Strings Lab',
    language: 'Hindi',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/08/02/audio_884fe92c21.mp3?filename=cinematic-time-lapse-115672.mp3',
    coverUrl: hindiDanceCover,
    duration: '0:30',
    category: 'Hindi',
    tags: ['hindi', 'travel', 'cinematic', 'vlog', 'epic'],
    notes: [330, 392, 440, 493, 523, 659, 587, 493],
    tempo: 112,
  },

  // Bhojpuri Sample Tracks
  {
    id: 'bh-lollypop-dj',
    title: 'Lollypop Lagelu (DJ Beat)',
    artist: 'Pawan Singh • Purvanchal Mix',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3?filename=indian-tabla-groove-21849.mp3',
    coverUrl: bhojpuriDjCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'pawansingh', 'lollypop', 'dj', 'dance'],
    notes: [392, 440, 523, 587, 523, 440, 392, 330, 392, 440, 523, 659, 587],
    tempo: 132,
  },
  {
    id: 'bh-nathuniya-groove',
    title: 'Nathuniya Stage Groove',
    artist: 'Khesari Lal Yadav & Priyanka Singh',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3?filename=indian-tabla-groove-21849.mp3',
    coverUrl: bhojpuriFolkCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'khesarilal', 'nathuniya', 'dholak', 'stage'],
    notes: [440, 523, 587, 659, 587, 523, 440, 392, 440, 523, 587],
    tempo: 130,
  },
  {
    id: 'bh-raja-ji-dilwa',
    title: 'Raja Ji Ke Dilwa',
    artist: 'Shilpi Raj',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/03/10/audio_c35043a9d9.mp3?filename=happy-day-113985.mp3',
    coverUrl: bhojpuriFolkCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'shilpiraj', 'melody', 'viral', 'reels'],
    notes: [523, 587, 659, 698, 659, 587, 523, 440, 493, 523],
    tempo: 122,
  },
  {
    id: 'bh-pudina-hasina',
    title: 'Pudina Ae Hasina',
    artist: 'Pawan Singh & Anupama Yadav',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/01/18/audio_d0a13f69d2.mp3?filename=electronic-future-beats-117997.mp3',
    coverUrl: bhojpuriDjCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'pawansingh', 'pudina', 'comedy', 'dance'],
    notes: [330, 330, 392, 440, 440, 392, 330, 293, 330, 392, 440, 523],
    tempo: 134,
  },
  {
    id: 'bh-ara-jila-dholak',
    title: 'Ara Jila Dholak Mix',
    artist: 'Purabiya Folk & Dholak Studio',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2021/08/04/audio_12b0c7443c.mp3?filename=meditation-flute-relax-6047.mp3',
    coverUrl: bhojpuriFolkCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'arah', 'dholak', 'folk', 'purabiya'],
    notes: [330, 392, 440, 523, 587, 523, 440, 392, 330, 261, 330],
    tempo: 136,
  },
  {
    id: 'bh-hari-hari-odhani',
    title: 'Hari Hari Odhani',
    artist: 'Pawan Singh & Anupama Yadav',
    language: 'Bhojpuri',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
    coverUrl: bhojpuriDjCover,
    duration: '0:30',
    category: 'Bhojpuri',
    tags: ['bhojpuri', 'odhani', 'pawansingh', 'trending', 'reels'],
    notes: [440, 493, 523, 587, 523, 493, 440, 392, 330, 392, 440],
    tempo: 132,
  },
];
