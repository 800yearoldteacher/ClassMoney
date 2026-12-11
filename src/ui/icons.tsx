// 그림 한곳 관리: 화면에 쓰는 그림은 모두 이 파일을 거칩니다.
// - 지금은 이모지를 쓰고, 나중에 이미지 파일(public/images/이름.png)을 넣으면 UI_ICONS의 값을 'img:이름'으로 바꾸기만 하면 됩니다.
// - 직업·모듈·상품 그림처럼 설정에 저장된 값도 'img:이름'이면 이미지로 보여 줍니다.
import type { CSSProperties } from 'react';

const BASE = import.meta.env.BASE_URL;

/** 화면 곳곳의 고정 그림. 'img:이름'이면 public/images/이름.png 를 씁니다. */
export const UI_ICONS = {
  logo: '🌰',
  teacher: '🧑‍🏫',
  board: '🏫',
  student: '🧒',
  navPayroll: '🧾',
  navTreasury: '💰',
  navBank: '🏦',
  navSnack: '🍪',
  navSeats: '🪑',
  navPrints: '🖨️',
  navWallets: '👛',
  navRent: '🏠',
  navWorklog: '✅',
  navStock: '📈',
  navInsurance: '🛡️',
  navAuction: '🔨',
  navCredit: '⭐',
  navStudents: '🧒',
  navTax: '🏛️',
  navModules: '🧩',
  navSettings: '⚙️',
  navDevices: '💻',
} as const;

export type UiIconName = keyof typeof UI_ICONS;

export function iconSrc(value: string): string | null {
  return value.startsWith('img:') ? `${BASE}images/${value.slice(4)}.png` : null;
}

/** 이모지 또는 이미지 그림. size는 글자 크기(em 단위로 맞춤) */
export function Icon({ value, size = '1em', label, style }: { value: string; size?: string; label?: string; style?: CSSProperties }) {
  const src = iconSrc(value);
  if (src) {
    return <img src={src} alt={label ?? ''} style={{ width: size, height: size, objectFit: 'contain', verticalAlign: 'middle', ...style }} />;
  }
  return (
    <span aria-hidden={!label} aria-label={label} style={{ fontSize: size, lineHeight: 1, ...style }}>
      {value}
    </span>
  );
}

export function UiIcon({ name, size, label }: { name: UiIconName; size?: string; label?: string }) {
  return <Icon value={UI_ICONS[name]} size={size} label={label} />;
}

// ── 앱 아이콘(브라우저 탭·바탕화면) ─────────────────────────

/** 고를 수 있는 앱 아이콘. 파일은 public/app-icons/icon-1.png ~ icon-3.png */
export const APP_ICON_CHOICES = [
  { id: 1, label: '반짝이는 지폐와 동전' },
  { id: 2, label: '손그림 지폐와 동전' },
  { id: 3, label: '단순한 지폐와 동전' },
] as const;

export type AppIconId = (typeof APP_ICON_CHOICES)[number]['id'];

const APP_ICON_KEY = 'classmoney.appIcon';

/** 작은 크기(192·512px)로 줄인 아이콘 주소. 원본(icon-N.png)은 너무 커서 화면에서 쓰지 않습니다. */
export function appIconUrl(id: number, size: 192 | 512 = 192): string {
  return `${BASE}app-icons/icon-${id}-${size}.png`;
}

export function getAppIcon(): AppIconId {
  const v = Number(localStorage.getItem(APP_ICON_KEY));
  return (APP_ICON_CHOICES.some((c) => c.id === v) ? v : 1) as AppIconId;
}

/** 이 기기의 브라우저 탭·홈 화면 아이콘을 바꿉니다. 파일이 아직 없으면 도토리 그림을 그대로 둡니다. */
export function applyAppIcon(id: AppIconId = getAppIcon()) {
  localStorage.setItem(APP_ICON_KEY, String(id));
  const url = appIconUrl(id);
  const probe = new Image();
  probe.onload = () => {
    for (const rel of ['icon', 'apple-touch-icon']) {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.type = 'image/png';
      link.href = url;
    }
    // 홈 화면에 설치할 때 쓰는 앱 정보(manifest)도 고른 아이콘으로 바꿉니다.
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifest) manifest.href = `${BASE}manifest-${id}.webmanifest`;
  };
  probe.src = url;
}
