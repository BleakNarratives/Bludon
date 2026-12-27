import { createModelBackend } from './model-backend.ts';
import { createServiceBackend } from './service-backend.ts';

export { findModelProblem } from './model-backend.ts';

/** The models and the services that the developer can connect, for the screen and for the wizard. */
export function createConnections(
  home: string,
  repo: string,
): ReturnType<typeof createModelBackend> & ReturnType<typeof createServiceBackend> {
  return { ...createModelBackend(home, repo), ...createServiceBackend(home, repo) };
}
