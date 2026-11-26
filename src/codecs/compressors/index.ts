import { CompressorRegistry } from './registry';
import { PVRTCCompressor } from './pvrtc-compressor';
import { ETCCompressor } from './etc-compressor';
import { ASTCCompressor } from './astc-compressor';
import { BCNCompressor } from './bcn-compressor';
import { RAWCompressor } from './raw-compressor';

let registered = false;

export function ensureDefaultCompressorsRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;
  CompressorRegistry.register(new PVRTCCompressor());
  CompressorRegistry.register(new ETCCompressor());
  CompressorRegistry.register(new ASTCCompressor());
  CompressorRegistry.register(new BCNCompressor());
  CompressorRegistry.register(new RAWCompressor());
}

export { CompressorRegistry };
export { PVRTCCompressor } from './pvrtc-compressor';
export { ETCCompressor } from './etc-compressor';
export { ASTCCompressor } from './astc-compressor';
export { BCNCompressor } from './bcn-compressor';
export { RAWCompressor } from './raw-compressor';
