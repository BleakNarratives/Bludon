import { testEngine } from './engine.fixture.ts';
import { PODMAN } from './engines.ts';

// Its machine is off on most computers. `UDON_TEST_PODMAN=1 bun test` runs these too.
testEngine(PODMAN, 'UDON_TEST_PODMAN');
