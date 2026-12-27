import type { Ability, AbilityAnswer } from './ability.ts';

export interface ComputerAction {
  readonly name: string;
  /** Says to an agent what it does and what it takes. */
  readonly about: string;
}

/** Uses the programs on the screen of the developer. Nothing keeps it away from the computer. */
export interface ComputerProvider extends Ability {
  /** These only look. */
  readonly looks: readonly ComputerAction[];
  /** These change something. */
  readonly actions: readonly ComputerAction[];
  readonly run: (
    action: string,
    input: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ) => Promise<AbilityAnswer>;
}
