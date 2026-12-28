import type { AuditLog, AuditReader } from './ports/audit.js';

type WithoutAuditRecord<T> = T extends AuditLog
  ? AuditReader
  : T extends Pick<AuditLog, 'record'>
    ? Omit<T, 'record'>
    : T;

export type ReadStores<D> = {
  readonly [K in keyof D]: WithoutAuditRecord<D[K]>;
};

/** A command receives stores bound to the same transaction as its audit and other writes. */
export abstract class CommandContext<D> {
  private readonly commandContextBrand = true;

  protected constructor(protected readonly txStores: D) {}

  get stores(): ReadStores<D> {
    return this.txStores as ReadStores<D>;
  }

  abstract run<T>(work: (stores: D) => Promise<T>): Promise<T>;

  snapshot<T>(work: (stores: ReadStores<D>) => Promise<T>): Promise<T> {
    return this.run((stores) => work(stores as ReadStores<D>));
  }

  select<S>(select: (stores: D) => S): CommandContext<S> {
    return new SelectedCommands(this, select, select(this.txStores));
  }
}

class SelectedCommands<D, S> extends CommandContext<S> {
  constructor(
    private readonly source: CommandContext<D>,
    private readonly selectStores: (stores: D) => S,
    selected: S,
  ) {
    super(selected);
  }

  override snapshot<T>(work: (stores: ReadStores<S>) => Promise<T>) {
    return this.source.snapshot(() => work(this.stores));
  }

  run<T>(work: (stores: S) => Promise<T>): Promise<T> {
    return this.source.run((stores) => work(this.selectStores(stores)));
  }
}

export function commandOperation<D, A extends unknown[], R>(
  work: (stores: D, ...args: A) => Promise<R>,
): (context: CommandContext<D>, ...args: A) => Promise<R> {
  return (context, ...args) => context.run((stores) => work(stores, ...args));
}
