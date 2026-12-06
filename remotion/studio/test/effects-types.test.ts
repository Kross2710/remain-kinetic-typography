import type {Effect} from '../effects.mjs';

const accept = (_options: Pick<Effect, 'fade'>) => {};
accept({});
accept({fade: true});
// @ts-expect-error Runtime validation requires a disabled fade to be omitted.
accept({fade: false});
