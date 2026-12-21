export type StartupStage = 'config' | 'sdk' | 'map' | 'layers';

// Probe only on failure so a working map never competes with an extra WebGL context.
export function hasWebGL(createCanvas = () => document.createElement('canvas')) {
  for (const type of ['webgl2', 'webgl'] as const) {
    try {
      const canvas = createCanvas();
      const gl = type === 'webgl2' ? canvas.getContext('webgl2') : canvas.getContext('webgl');
      if (!gl) continue;
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Optional extension. */ }
      return true;
    } catch {
      // A browser policy can block one context type while allowing the other.
    }
  }
  return false;
}

export function mapStartupMessage(stage: StartupStage, error: unknown, configTimedOut: boolean,
  online = navigator.onLine, probe = hasWebGL) {
  if (stage === 'map' && !probe()) {
    return '当前浏览器无法使用 WebGL。请开启硬件加速并重启浏览器。使用云电脑时，可改用本机浏览器打开。';
  }
  if (online === false) return '网络已断开，请联网后刷新页面。';
  if (stage === 'config') return configTimedOut
    ? '读取地图配置超时，请检查网络后刷新。'
    : '未能获取地图配置，请稍后刷新。若持续出现，请联系站点管理员。';
  if (stage === 'sdk') {
    if (error instanceof Error && error.message === '腾讯地图 GL SDK 初始化失败') {
      return '腾讯地图脚本未能初始化，请更新浏览器或换用其他浏览器打开。';
    }
    return '腾讯地图脚本加载失败，请检查网络或拦截插件是否阻止了 map.qq.com，然后刷新。';
  }
  return '地图初始化失败，请刷新页面或换用其他浏览器。若仍失败，请反馈浏览器名称和版本。';
}
