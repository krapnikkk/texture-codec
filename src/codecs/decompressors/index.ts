import { DecompressorRegistry } from './registry';
import { PVRTCDecompressor } from './pvrtc-decompressor';
import { ETCDecompressor } from './etc-decompressor';
import { ASTCDecompressor } from './astc-decompressor';
import { BCNDecompressor } from './bcn-decompressor';
import { RAWDecompressor } from './raw-decompressor';

let registered = false;

export function ensureDefaultDecompressorsRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;
  DecompressorRegistry.register(new PVRTCDecompressor());
  DecompressorRegistry.register(new ETCDecompressor());
  DecompressorRegistry.register(new ASTCDecompressor());
  DecompressorRegistry.register(new BCNDecompressor());
  DecompressorRegistry.register(new RAWDecompressor());
}

export { DecompressorRegistry };
export { PVRTCDecompressor } from './pvrtc-decompressor';
export { ETCDecompressor } from './etc-decompressor';
export { ASTCDecompressor } from './astc-decompressor';
export { BCNDecompressor } from './bcn-decompressor';
export { RAWDecompressor } from './raw-decompressor';
