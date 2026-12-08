import type { AdventureStart } from '../../../../src/core/starters';
import type { Command, CommandResult, GameEvent, OfflineReport, SaveData } from '../../../../src/core/types';
import { apply, applyOffline, createWorld, drainEvents, toSave } from '../../../../src/core/world';
import { loadPack } from '../../../../tools/load-packs';

export type SimulationInput = {
  now: number;
  pack: SaveData['pack'];
  seed: number;
  initial: SaveData | AdventureStart;
  imported?: boolean;
  command?: Command;
};

export interface SimulationResult {
  save: SaveData;
  report?: OfflineReport;
  result?: CommandResult;
  events?: GameEvent[];
}

const packs = { kanto: loadPack('kanto'), placeholder: loadPack('placeholder') };

/** 마지막 서버 상태에서 경과 시간을 한 번 정산한 뒤 요청한 플레이어 입력을 적용한다. */
export function simulate(input: SimulationInput): SimulationResult {
  const world = createWorld(
    packs[input.pack],
    input.initial,
    input.seed,
    input.now,
    input.imported ? input.seed : undefined,
  );
  const now = Math.max(world.now, input.now);
  const report = world.now < now ? applyOffline(world, now) : undefined;
  drainEvents(world);
  const result = input.command ? apply(world, input.command, now) : undefined;
  const events = drainEvents(world);
  return { save: toSave(world, now), report, result, events: events.length ? events : undefined };
}
