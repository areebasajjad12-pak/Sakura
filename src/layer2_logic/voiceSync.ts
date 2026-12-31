/**
 * Voice Synchronization Layer (TTS via Web Speech Synthesis + STT via MediaRecorder -> Gemini)
 * Uses MediaRecorder instead of webkitSpeechRecognition so voice input works reliably inside Electron.
 */
export function speakText(text: string, opts?: { voiceName?: string; rate?: number; onEnd?: () => void }): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const clean = text
    .replace(/```[\s\S]*?```/g, 'Code block omitted.')
    .replace(/[#*_`>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
  if (!clean) return;
  const utter = new SpeechSynthesisUtterance(clean.slice(0, 1200));
  utter.rate = opts?.rate ?? 1.0;
  if (opts?.voiceName) {
    const match = window.speechSynthesis.getVoices().find((v) => v.name === opts.voiceName);
    if (match) utter.voice = match;
  }
  utter.onend = () => opts?.onEnd?.();
  window.speechSynthesis.speak(utter);
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

export interface RecordedAudio {
  base64: string;
  mimeType: string;
}

export interface AudioRecorderHandle {
  stop: () => Promise<RecordedAudio>;
  cancel: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio blob'));
    reader.readAsDataURL(blob);
  });
}

export async function startAudioRecorder(): Promise<AudioRecorderHandle> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Microphone recording is not supported in this environment.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) =>
    MediaRecorder.isTypeSupported(t)
  );
  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const mimeType = recorder.mimeType ? recorder.mimeType.split(';')[0] : 'audio/webm';

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  recorder.start(250);

  const releaseTracks = () => {
    for (const track of stream.getTracks()) track.stop();
  };

  return {
    stop: () =>
      new Promise<RecordedAudio>((resolve, reject) => {
        if (recorder.state === 'inactive') {
          releaseTracks();
          reject(new Error('Recorder is already stopped.'));
          return;
        }
        recorder.onstop = async () => {
          releaseTracks();
          try {
            const blob = new Blob(chunks, { type: mimeType });
            if (blob.size < 400) {
              reject(new Error('Recording was too short.'));
              return;
            }
            const base64 = await blobToBase64(blob);
            resolve({ base64, mimeType });
          } catch (err) {
            reject(err);
          }
        };
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') recorder.stop();
      releaseTracks();
    },
  };
}
