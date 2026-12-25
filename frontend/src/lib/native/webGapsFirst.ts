// Its own file, so that it runs before the imports that follow it in main.tsx.
import { isNativeApp } from './platform';
import { fillWebGaps } from './webGaps';

if (isNativeApp()) fillWebGaps();
