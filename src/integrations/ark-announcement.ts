// Sponsor-provided campaign URLs are shared across locales.
export const ARK_PROMOTION_URL = 'https://www.volcengine.com/activity/agentplan?rc=N2RJ3T8R&utm_source=OWO&utm_medium=devrel-1&utm_campaign=hw&utm_term=Codex-docs&utm_content=hw';
export const SEEDANCE_PROMOTION_URL = 'https://www.volcengine.com/activity/seedance25?utm_source=OWO&utm_medium=devrel-1&utm_campaign=hw&utm_term=Codex-docs&utm_content=hw';

const zhCN = {
  announcement: 'Agent Plan 仅需 ¥9.9 起',
  announcementWide: '字节跳动 Agent Plan 仅需 ¥9.9 起',
  label: '火山方舟 · Agent plan & Coding plan 仅需 ¥9.9 起',
  title: '从写代码，到创作下一幕',
  intro: '探索 字节跳动 - 火山方舟 的 AI 编程与视频创作活动。',
  close: '关闭火山方舟活动',
  agent: {
    title: 'Agent Plan & Coding Plan',
    description: '一站体验多款热门模型，为 AI 编程与智能体开发提供更多选择。新用户可联系（微信: goo_lvyouyou）免费体验 9.9 agent plan。',
    action: '查看套餐优惠',
    imageAlt: '火山方舟 Agent Plan 与 Coding Plan 活动，价格 ¥9.9 起',
  },
  seedance: {
    title: 'Seedance 2.5',
    description: '让创意，跃然成片。探索 30 秒视频、多模态参考与局部编辑，把脑海中的画面变成下一支作品。',
    action: '探索视频创作',
    imageAlt: 'Seedance 2.5 视频创作活动：30 秒视频、多模态参考、局部编辑',
  },
};

// Visible copy converted from zhCN with the project's locked OpenCC s2twp.
const zhTW: typeof zhCN = {
  "announcement": "Agent Plan 僅需 ¥9.9 起",
  "announcementWide": "字節跳動 Agent Plan 僅需 ¥9.9 起",
  "label": "火山方舟 · Agent plan & Coding plan 僅需 ¥9.9 起",
  "title": "從寫程式碼，到創作下一幕",
  "intro": "探索 字節跳動 - 火山方舟 的 AI 程式設計與影片創作活動。",
  "close": "關閉火山方舟活動",
  "agent": {
    "title": "Agent Plan & Coding Plan",
    "description": "一站體驗多款熱門模型，為 AI 程式設計與智能體開發提供更多選擇。新使用者可聯絡（微信: goo_lvyouyou）免費體驗 9.9 agent plan。",
    "action": "檢視套餐優惠",
    "imageAlt": "火山方舟 Agent Plan 與 Coding Plan 活動，價格 ¥9.9 起"
  },
  "seedance": {
    "title": "Seedance 2.5",
    "description": "讓創意，躍然成片。探索 30 秒影片、多模態參考與局部編輯，把腦海中的畫面變成下一支作品。",
    "action": "探索影片創作",
    "imageAlt": "Seedance 2.5 影片創作活動：30 秒影片、多模態參考、局部編輯"
  }
};

export function getArkAnnouncementContent(locale: string) {
  if (locale === 'zh-CN') return zhCN;
  if (locale === 'zh-TW') return zhTW;
  return null;
}
