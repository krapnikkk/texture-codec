import {
  CODEC_REGISTRY,
  compareRgbaImages,
  sniffTextureContainer,
  type CodecContainer,
} from 'texture-codec/core';
import {
  TextureCodecWorkerFacade,
  isTextureCodecWorkerCanceledError,
} from 'texture-codec/worker';

interface E2eCaseSummary {
  container: CodecContainer;
  encodedBytes: number;
  psnrRgb: number;
  ssim: number;
}

interface E2eResult {
  ok: boolean;
  registryContainers: number;
  cases: E2eCaseSummary[];
  comparePsnrRgb?: number;
  cancelVerified?: boolean;
  dynamicEvalBlocked?: boolean;
  durationMs: number;
  error?: string;
}

declare global {
  interface Window {
    __TCO_E2E_RESULT__?: E2eResult;
  }
}

function createTestRgba(width: number, height: number) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / Math.max(1, width - 1)) * 255);
      data[i + 1] = Math.round((y / Math.max(1, height - 1)) * 255);
      data[i + 2] = ((x * 5 + y * 9) & 0xff);
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

async function runE2e(): Promise<void> {
  const startMs = performance.now();
  const outputEl = document.getElementById('result');
  const worker = new TextureCodecWorkerFacade({ maxWorkers: 2 });
  const cspViolations: string[] = [];
  const onCspViolation = (event: SecurityPolicyViolationEvent) => {
    cspViolations.push(
      `${event.violatedDirective}: ${event.blockedURI || event.sourceFile || 'inline'}`
    );
  };
  window.addEventListener('securitypolicyviolation', onCspViolation);

  try {
    const registryContainers = Object.keys(CODEC_REGISTRY).length;
    if (registryContainers !== 8) {
      throw new Error(`Expected 8 registered containers, got ${registryContainers}`);
    }

    const image = createTestRgba(32, 32);

    const targets: Array<{ container: CodecContainer; options: Record<string, unknown>; minPsnr: number }> = [
      { container: 'astc', options: { blockX: 4, blockY: 4 }, minPsnr: 22 },
      { container: 'basis', options: { format: 'UASTC' }, minPsnr: 22 },
      { container: 'dds', options: { format: 'BC7' }, minPsnr: 24 },
      { container: 'ktx', options: { format: 'ETC2_RGBA' }, minPsnr: 22 },
      { container: 'ktx2', options: { format: 'UASTC' }, minPsnr: 22 },
      { container: 'pvr', options: { format: 'PVRTC_4BPP_RGBA' }, minPsnr: 15 },
    ];

    const cases = await Promise.all(
      targets.map(async (target) => {
        const encoded = await worker.encode(target.container, image, target.options as never);
        const sniffed = sniffTextureContainer(encoded.data);
        if (sniffed !== target.container) {
          throw new Error(`Expected sniffed container ${target.container}, got ${String(sniffed)}`);
        }
        const decoded = await worker.decodePreview(target.container, encoded.data);
        if (decoded.width !== image.width || decoded.height !== image.height) {
          throw new Error(`${target.container} decoded dimensions mismatch`);
        }
        const metrics = compareRgbaImages(image, decoded);
        if (metrics.psnrRgb < target.minPsnr) {
          throw new Error(
            `${target.container} PSNR too low: ${metrics.psnrRgb.toFixed(2)} dB < ${target.minPsnr} dB`
          );
        }
        return {
          container: target.container,
          encodedBytes: encoded.data.byteLength,
          psnrRgb: Number(metrics.psnrRgb.toFixed(2)),
          ssim: Number(metrics.ssim.toFixed(3)),
        };
      })
    );

    const compared = await worker.compareFormat('astc', image, { blockX: 4, blockY: 4 });
    if (!Number.isFinite(compared.metrics.psnrRgb) || compared.metrics.psnrRgb < 22) {
      throw new Error(`compareFormat returned unexpected PSNR: ${compared.metrics.psnrRgb}`);
    }

    const abortController = new AbortController();
    abortController.abort(new Error('intentional abort'));
    let cancelVerified = false;
    try {
      await worker.encode('astc', image, { blockX: 4, blockY: 4 }, { signal: abortController.signal });
    } catch (error) {
      cancelVerified = isTextureCodecWorkerCanceledError(error);
    }
    if (!cancelVerified) {
      throw new Error('AbortSignal did not reject with TextureCodecWorkerCanceledError');
    }

    if (cspViolations.length > 0) {
      throw new Error(`CSP violations detected: ${cspViolations.join('; ')}`);
    }

    let dynamicEvalBlocked: boolean | undefined;
    if (new URLSearchParams(window.location.search).get('strictCsp') === '1') {
      window.removeEventListener('securitypolicyviolation', onCspViolation);
      try {
        new Function('return 1');
        dynamicEvalBlocked = false;
      } catch {
        dynamicEvalBlocked = true;
      }
    }

    const result: E2eResult = {
      ok: true,
      registryContainers,
      cases,
      comparePsnrRgb: Number(compared.metrics.psnrRgb.toFixed(2)),
      cancelVerified,
      dynamicEvalBlocked,
      durationMs: Math.round(performance.now() - startMs),
    };
    window.__TCO_E2E_RESULT__ = result;
    if (outputEl) {
      outputEl.textContent = `PASS: ${JSON.stringify(result, null, 2)}`;
    }
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const result: E2eResult = {
      ok: false,
      registryContainers: 0,
      cases: [],
      durationMs: Math.round(performance.now() - startMs),
      error: message,
    };
    window.__TCO_E2E_RESULT__ = result;
    if (outputEl) {
      outputEl.textContent = `FAIL: ${message}`;
    }
  } finally {
    window.removeEventListener('securitypolicyviolation', onCspViolation);
    worker.dispose();
  }
}

void runE2e();
