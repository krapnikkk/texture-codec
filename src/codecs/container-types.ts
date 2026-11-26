import type { CodecContainer, IDecoder, IEncoder } from '../core/index';

export interface ContainerCodecEntry {
  encoder?: IEncoder;
  decoder?: IDecoder;
}

export interface ContainerCodecPlugin<C extends CodecContainer = CodecContainer>
  extends ContainerCodecEntry {
  readonly container: C;
}
