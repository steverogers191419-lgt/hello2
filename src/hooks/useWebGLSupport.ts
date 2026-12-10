import { useEffect, useState } from 'react';

export interface WebGLCapabilities {
  supported: boolean;
  isSoftwareGl: boolean;
  isLowPower: boolean;
  isNarrow: boolean;
}

function probeWebGL(): WebGLCapabilities {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { supported: true, isSoftwareGl: false, isLowPower: false, isNarrow: false };
  }

  const isNarrow = window.innerWidth < 768;
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency
    ? navigator.hardwareConcurrency
    : 8;

  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (!gl) {
      return {
        supported: false,
        isSoftwareGl: true,
        isLowPower: true,
        isNarrow,
      };
    }

    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    const isLowPower = isNarrow || cores <= 4 || isSoftwareGl;

    return {
      supported: true,
      isSoftwareGl,
      isLowPower,
      isNarrow,
    };
  } catch {
    return {
      supported: false,
      isSoftwareGl: true,
      isLowPower: true,
      isNarrow,
    };
  }
}

export function useWebGLSupport(): WebGLCapabilities {
  const [caps, setCaps] = useState<WebGLCapabilities>(() => probeWebGL());

  useEffect(() => {
    let lastWidth = window.innerWidth;
    const onResize = () => {
      // Ignore tiny iOS Safari address-bar height-only resizes
      if (Math.abs(window.innerWidth - lastWidth) < 2) return;
      lastWidth = window.innerWidth;
      const nextNarrow = window.innerWidth < 768;
      const cores = navigator.hardwareConcurrency || 8;
      setCaps((prev) => ({
        ...prev,
        isNarrow: nextNarrow,
        isLowPower: nextNarrow || cores <= 4 || prev.isSoftwareGl,
      }));
    };

    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return caps;
}
