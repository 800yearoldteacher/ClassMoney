// 인쇄 도우미: 종이 방향을 정하고 인쇄 창을 엽니다. 인쇄 머리말(학급 이름·날짜)도 여기서 만듭니다.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ClassDoc } from '../data/types';
import { todaySeoul } from '../domain/dates';

/** 종이 방향을 정해 인쇄합니다(기본: 가로). */
export function printPage(orientation: 'landscape' | 'portrait' = 'landscape') {
  const style = document.createElement('style');
  style.textContent = `@page { size: A4 ${orientation}; margin: 10mm; }`;
  document.head.appendChild(style);
  const done = () => {
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

/**
 * 화면에 없는 내용만 따로 인쇄합니다(급여명세서·확인증·보관한 배치 등).
 * 잠깐 인쇄용 판을 붙였다가, 인쇄 창이 닫히면 지웁니다.
 */
export function printElement(node: ReactNode, orientation: 'landscape' | 'portrait' = 'portrait') {
  const host = document.createElement('div');
  host.className = 'print-solo';
  document.body.appendChild(host);
  document.body.classList.add('printing-solo');
  const root = createRoot(host);
  root.render(node);
  const cleanup = () => {
    root.unmount();
    host.remove();
    document.body.classList.remove('printing-solo');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  // 그림이 그려질 시간을 조금 둡니다.
  setTimeout(() => printPage(orientation), 150);
}

/** 날짜를 '2026년 12월 10일'처럼. 시각까지 있는 값(저장 시각)은 서울 날짜로 바꿉니다. */
export function koreanDate(iso: string = todaySeoul()): string {
  const day = iso.length > 10 ? todaySeoul(new Date(iso)) : iso;
  const [y, m, d] = day.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 인쇄할 때만 보이는 머리말 */
export function PrintHeader({ cls, title }: { cls: ClassDoc; title: string }) {
  return (
    <div className="print-only print-header">
      <b>{cls.name}</b> · {title}
      <span style={{ float: 'right' }}>{koreanDate()}</span>
    </div>
  );
}
