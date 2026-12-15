// Maps @minecraft/server and @minecraft/server-ui to in-memory mocks so the pack's scripts
// can run under Node for tests. Usage: node --import ./tools/test/register.mjs --test tools/test/
import { register } from 'node:module';

register('./loader.mjs', import.meta.url);
