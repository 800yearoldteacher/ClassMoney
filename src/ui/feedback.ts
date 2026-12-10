// 누를 때 소리·진동 피드백(저학년 화면). 기기 설정에서 소리를 끄면 진동만 합니다.
import { isSoundOn } from './devicePrefs';

let ctx: AudioContext | null = null;

function tone(freq: number, ms: number, when = 0, type: OscillatorType = 'sine') {
  if (!isSoundOn()) return;
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.02);
  } catch {
    /* 소리를 낼 수 없는 기기는 조용히 넘어갑니다. */
  }
}

function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* 무시 */
  }
}

export function feedback(kind: 'ok' | 'warn' | 'undo' | 'error') {
  switch (kind) {
    case 'ok':
      tone(880, 110);
      tone(1320, 140, 0.09);
      vibrate(25);
      break;
    case 'warn':
      tone(392, 180, 0, 'triangle');
      vibrate([30, 40, 30]);
      break;
    case 'undo':
      tone(660, 90);
      tone(440, 120, 0.08);
      vibrate(15);
      break;
    case 'error':
      tone(220, 260, 0, 'square');
      vibrate([60, 40, 60]);
      break;
  }
}
