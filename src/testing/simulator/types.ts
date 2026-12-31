export interface SimulationChoice {
  readonly id: string;
  readonly category: string;
  readonly service: string;
  readonly api: string;
  readonly fault: string;
  readonly label: string;
}
type LocalCase<F, T> = {
  [K in keyof F & string]: Pick<SimulationChoice, 'id' | 'label'> & {
    readonly fault: K;
    readonly run: (input: Readonly<F[K]>) => T | Promise<T>;
  }
}[keyof F & string];
export interface Operation<F, T> extends Pick<SimulationChoice, 'category' | 'service' | 'api'> {
  readonly cases: readonly LocalCase<F, T>[];
}
export interface Simulator<T> {
  readonly catalog: readonly SimulationChoice[];
  run(id: unknown): Promise<T>;
}
export interface Run<T> {
  readonly port?: () => T | Promise<T>;
  result?: { value: T };
}
export interface SimulationScope { registered: boolean; returned: boolean }
