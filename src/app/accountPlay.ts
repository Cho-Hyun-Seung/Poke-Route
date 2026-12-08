import type { Command } from '../core/types';
import {
  sendGameOperation,
  type AccountState,
  type GameFailure,
  type GameOperation,
  type GameReply,
} from '../net/accountGame';

type Intent = { command: Command } | { checkpoint: true } | { start: GameOperation };
type Position = { gameId: string; revision: number };

/** 한 계정 모험의 클릭과 정산을 순서대로 전송한다. 응답을 잃은 요청은 같은 본문으로만 재전송한다. */
export class AccountPlay {
  private tail = Promise.resolve();
  private uncertain: GameOperation | null = null;
  private conflict: GameFailure | null = null;
  private active = true;
  private count = 0;
  constructor(
    private position: Position | null,
    private readonly accept: (state: AccountState) => void,
  ) {}

  get unconfirmed() {
    return this.count > 0 || this.uncertain !== null;
  }
  wait() {
    return this.tail;
  }
  stop() {
    this.active = false;
  }

  send(intent: Intent): Promise<GameReply> {
    this.count++;
    const job = this.tail
      .then(() => this.run(intent))
      .finally(() => {
        this.count--;
      });
    this.tail = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  private async deliver(operation: GameOperation): Promise<GameReply> {
    let reply = await sendGameOperation(operation);
    if (this.active && !reply.ok && reply.reason === 'network') reply = await sendGameOperation(operation);
    if (!this.active) return { ok: false, reason: 'auth' };
    if (reply.ok) {
      this.uncertain = null;
      this.position = reply.state;
      this.accept(reply.state);
    } else if (reply.reason === 'network' || reply.reason === 'server') {
      this.uncertain = operation;
    } else if (reply.reason === 'conflict' || reply.reason === 'account_save_changed') {
      this.conflict = reply;
      this.uncertain = null;
    } else if (reply.reason === 'rate_limited' && operation.path === '/game/start') {
      this.uncertain = operation;
    } else if (reply.reason !== 'rate_limited') {
      this.uncertain = null;
    }
    return reply;
  }

  private async run(intent: Intent): Promise<GameReply> {
    if (!this.active) return { ok: false, reason: 'auth' };
    if (this.conflict) return this.conflict;
    if (this.uncertain) {
      const prior = this.uncertain;
      const result = await this.deliver(prior);
      if (
        !result.ok ||
        'start' in intent ||
        ('checkpoint' in intent && prior.path === '/saves/main') ||
        ('command' in intent &&
          prior.path === '/game/actions' &&
          JSON.stringify(intent.command) === JSON.stringify(prior.body.command))
      )
        return result;
    }
    if ('start' in intent) return this.deliver(intent.start);
    if (!this.position) return { ok: false, reason: 'invalid' };
    const { gameId, revision: baseRevision } = this.position;
    const base = { gameId, baseRevision, requestId: crypto.randomUUID() };
    return this.deliver(
      'command' in intent
        ? { path: '/game/actions', body: { ...base, command: intent.command } }
        : { path: '/saves/main', body: base },
    );
  }
}
