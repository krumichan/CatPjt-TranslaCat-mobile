// Metro가 빌드할 때 모든 경로를 확정할 수 있도록 정지 그림과 동작 시트를 나란히 등록한다.
export const mascotAssets = {
  photo: {
    "white": [
      require("../../assets/mascots/white/camera.png"),
      require("../../assets/mascots/white/camera-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/camera.png"),
      require("../../assets/mascots/ink-light/camera-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/camera.png"),
      require("../../assets/mascots/ink-dark/camera-frames.png"),
    ],
  },
  voice: {
    "white": [
      require("../../assets/mascots/white/voice.png"),
      require("../../assets/mascots/white/voice-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/voice.png"),
      require("../../assets/mascots/ink-light/voice-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/voice.png"),
      require("../../assets/mascots/ink-dark/voice-frames.png"),
    ],
  },
  learning: {
    "white": [
      require("../../assets/mascots/white/study.png"),
      require("../../assets/mascots/white/study-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/study.png"),
      require("../../assets/mascots/ink-light/study-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/study.png"),
      require("../../assets/mascots/ink-dark/study-frames.png"),
    ],
  },
  chat: {
    "white": [
      require("../../assets/mascots/white/chat.png"),
      require("../../assets/mascots/white/chat-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/chat.png"),
      require("../../assets/mascots/ink-light/chat-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/chat.png"),
      require("../../assets/mascots/ink-dark/chat-frames.png"),
    ],
  },
  settings: {
    "white": [
      require("../../assets/mascots/white/settings.png"),
      require("../../assets/mascots/white/settings-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/settings.png"),
      require("../../assets/mascots/ink-light/settings-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/settings.png"),
      require("../../assets/mascots/ink-dark/settings-frames.png"),
    ],
  },
  welcome: {
    "white": [
      require("../../assets/mascots/white/home.png"),
      require("../../assets/mascots/white/home-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/home.png"),
      require("../../assets/mascots/ink-light/home-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/home.png"),
      require("../../assets/mascots/ink-dark/home-frames.png"),
    ],
  },
  ledger: {
    "white": [
      require("../../assets/mascots/white/accountbook.png"),
      require("../../assets/mascots/white/accountbook-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/accountbook.png"),
      require("../../assets/mascots/ink-light/accountbook-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/accountbook.png"),
      require("../../assets/mascots/ink-dark/accountbook-frames.png"),
    ],
  },
  novels: {
    "white": [
      require("../../assets/mascots/white/novel.png"),
      require("../../assets/mascots/white/novel-frames.png"),
    ],
    "ink-light": [
      require("../../assets/mascots/ink-light/novel.png"),
      require("../../assets/mascots/ink-light/novel-frames.png"),
    ],
    "ink-dark": [
      require("../../assets/mascots/ink-dark/novel.png"),
      require("../../assets/mascots/ink-dark/novel-frames.png"),
    ],
  },
} as const;

export type CatScene = keyof typeof mascotAssets;

/** 전용 고양이가 없는 단어장·문의·듣기는 원래 삽화를 계속 쓴다. */
export function hasCat(scene: string): scene is CatScene {
  return Object.prototype.hasOwnProperty.call(mascotAssets, scene);
}
