// 이 기기만의 화면 설정(학급용): 화면 크기, 소리 켜기·끄기. 기기의 브라우저 저장소에만 둡니다.
const ZOOM_KEY = 'classmoney.boardZoom';
const SOUND_KEY = 'classmoney.sound';

/** 고를 수 있는 화면 크기(%) — 전자칠판은 크게, 태블릿은 보통 */
export const ZOOM_STEPS = [100, 115, 130, 150, 175] as const;

export function getBoardZoom(): number {
  const v = Number(localStorage.getItem(ZOOM_KEY));
  return (ZOOM_STEPS as readonly number[]).includes(v) ? v : 100;
}

export function setBoardZoom(v: number) {
  localStorage.setItem(ZOOM_KEY, String(v));
}

/** 다음 크기(마지막이면 처음으로) */
export function nextZoom(v: number): number {
  const i = (ZOOM_STEPS as readonly number[]).indexOf(v);
  return ZOOM_STEPS[(i + 1) % ZOOM_STEPS.length];
}

export function isSoundOn(): boolean {
  return localStorage.getItem(SOUND_KEY) !== 'off';
}

export function setSoundOn(on: boolean) {
  localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
}
