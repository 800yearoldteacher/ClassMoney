// 여러 화면이 함께 쓰는 학급 기본 데이터(학급 설정·학생 칸·직업·모듈)
import { useMemo } from 'react';
import type { WithId } from '../data/store';
import type { ClassDoc, Job, ModuleDoc, Slot } from '../data/types';
import { useDoc, useList, useRepo } from './session';

export interface ClassData {
  cls: WithId<ClassDoc> | null;
  slots: WithId<Slot>[];
  jobs: WithId<Job>[];
  modules: WithId<ModuleDoc>[];
  jobMap: Map<string, WithId<Job>>;
  slotMap: Map<number, WithId<Slot>>;
  loading: boolean;
}

export function useClassData(): ClassData {
  const repo = useRepo();
  const cls = useDoc<ClassDoc>(repo.classPath);
  const slots = useList<Slot>(repo.path('slots'));
  const jobs = useList<Job>(repo.path('jobs'));
  const modules = useList<ModuleDoc>(repo.path('modules'));
  // 디지털 모드면 장부 기록과 함께 통장 잔액도 바뀌게 저장소에 알려 줍니다.
  if (cls.data) repo.setMode(cls.data.mode);
  return useMemo(() => {
    const sortedSlots = [...slots.data].sort((a, b) => a.no - b.no);
    const sortedJobs = [...jobs.data].sort((a, b) => a.order - b.order);
    return {
      cls: cls.data,
      slots: sortedSlots,
      jobs: sortedJobs,
      modules: [...modules.data].sort((a, b) => a.order - b.order),
      jobMap: new Map(sortedJobs.map((j) => [j.id, j])),
      slotMap: new Map(sortedSlots.map((s) => [s.no, s])),
      loading: cls.loading || slots.loading || jobs.loading || modules.loading,
    };
  }, [cls.data, cls.loading, slots.data, slots.loading, jobs.data, jobs.loading, modules.data, modules.loading]);
}

/** 학생 표시 이름: "3번 다람쥐" */
export function slotLabel(slot: Pick<Slot, 'no' | 'nickname'> | undefined, no?: number): string {
  if (!slot) return `${no ?? '?'}번`;
  return slot.nickname ? `${slot.no}번 ${slot.nickname}` : `${slot.no}번`;
}

/** 'slot:3' / 'teacher' / 'auto' → 읽기 쉬운 이름 */
export function actorLabel(actor: string | null | undefined, slotMap: Map<number, Slot>): string {
  if (!actor) return '';
  if (actor === 'teacher') return '선생님';
  if (actor === 'auto') return '자동';
  if (actor.startsWith('slot:')) {
    const no = Number(actor.slice(5));
    return slotLabel(slotMap.get(no), no);
  }
  return actor;
}
