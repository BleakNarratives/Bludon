import { testEngine } from './engine.fixture.ts';
import { APPLE } from './engines.ts';

// Its service is off on most computers. `UDON_TEST_APPLE=1 bun test` runs these too.
testEngine(APPLE, 'UDON_TEST_APPLE');
