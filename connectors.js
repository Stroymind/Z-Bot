import { nativeGetJson, nativePostJson } from './ai.js';
import { deletePluginBundle, savePluginBundle } from './agent-surface.js';
import { applyThemePlugin, getActiveThemePlugin, getBotPlugins, listBots, listPlugins, savePlugins, toggleBotPlugin } from './bots.js';

function openInAppOrExternalAuth(targetApp, url, onResult) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return;
  try {
    if (window.ZoneNativeHaptic?.openInAppAuth) {
      window.__onZoneAuthResult = res => {
        try { onResult?.(res); } catch {}
      };
      window.ZoneNativeHaptic.openInAppAuth(
        String(targetApp?.id || ''),
        u,
        targetApp?.name ? `连接 ${targetApp.name}` : '授权连接',
        JSON.stringify(Array.isArray(targetApp?.tokenPrefixes) ? targetApp.tokenPrefixes : [])
      );
      return;
    }
    if (window.ZoneNativeHaptic?.openExternalUrl) {
      window.ZoneNativeHaptic.openExternalUrl(u);
      return;
    }
  } catch {}
  try { window.open(u, '_blank', 'noopener'); } catch { location.href = u; }
}

const CONN_KEY = 'zone-connected-apps-v1';

const THEME_LIST = [
  { id: 'apple-light', name: '纯净瓷白', desc: '纯白实面与深邃黑底自适应', color: '#111111' },
  { id: 'warm-linen', name: '暖白亚麻', desc: '温润书卷纸感浅暖色调', color: '#9a5b2f' },
  { id: 'mist-sage', name: '雾绿工作室', desc: '柔和低疲劳森林灰绿调', color: '#2e7d52' },
  { id: 'slate-pro', name: '冷灰工坊', desc: '冷静利落的效率蓝灰配色', color: '#2563eb' }
];

const CURATED_SKILLS = [];

const APP_BRAND_SVGS = {
  github: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-1.95c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.07.78 2.15v3.19c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>`,
  notion: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5.2 4.3L15.4 3.5c1-.08 1.3.04 1.9.48l2.5 1.78c.42.3.56.42.56.78v12.8c0 .76-.28 1.2-1.26 1.26l-11.2.68c-.74.04-1.08-.08-1.46-.56L4.2 17.8c-.42-.54-.58-.96-.58-1.44V5.66c0-.72.28-1.28 1.58-1.36z" fill="#fff" stroke="#111" stroke-width="1.5"/><path d="M8.7 9.4h1.6l3.3 5.2V9.4h1.5v7.5h-1.5L10.2 11.6v5.3H8.7V9.4z" fill="#111"/></svg>`,
  obsidian: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.6 2.3L7.2 6.4 4.8 14.5l4.9 6.8 6.8-.9 3.1-7.4-2.1-6.5-3.9-4.2zm-.8 4.1l2.7 3.1-1.9 7.8-4.5.7-1.7-4.9 2.3-4.7 3.1-2z" opacity=".95"/></svg>`,
  'google-workspace': `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.8 12.2c0-.7-.06-1.4-.18-2.05H12v3.9h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.49z"/><path fill="#34A853" d="M12 22c2.76 0 5.08-.91 6.77-2.47l-3.3-2.56c-.91.61-2.08.98-3.47.98-2.67 0-4.94-1.8-5.75-4.23H2.84v2.64A10.2 10.2 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.25 13.72A6.1 6.1 0 0 1 5.93 12c0-.6.11-1.18.32-1.72V7.64H2.84A10.2 10.2 0 0 0 1.8 12c0 1.65.4 3.21 1.04 4.36l3.41-2.64z"/><path fill="#EA4335" d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 2.99 14.76 2 12 2A10.2 10.2 0 0 0 2.84 7.64l3.41 2.64C7.06 7.85 9.33 6.05 12 6.05z"/></svg>`,
  figma: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#F24E1E" d="M8.5 3h3.5v6H8.5a3 3 0 0 1 0-6z"/><path fill="#FF7262" d="M12 3h3.5a3 3 0 0 1 0 6H12V3z"/><path fill="#A259FF" d="M8.5 9H12v6H8.5a3 3 0 0 1 0-6z"/><path fill="#1ABCFE" d="M15.5 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/><path fill="#0ACF83" d="M8.5 15H12v3a3 3 0 1 1-3.5-3z"/></svg>`,
  canva: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" opacity=".32"/><path d="M15.6 9.1A4.7 4.7 0 0 0 8 12.1a4.7 4.7 0 0 0 7.7 3.1"/></svg>`,
  composio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="3.5"/><circle cx="16" cy="12" r="3.5"/><path d="M10.8 9.7a4 4 0 0 1 2.4 0M10.8 14.3a4 4 0 0 0 2.4 0"/></svg>`,
  zapier: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></svg>`,
  linear: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><path d="M6.2 14.2L9.8 17.8M5.2 10.6L13.4 18.8M7.6 7.6L16.4 16.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
  todoist: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 8.5l4.2 2.4 9.8-5.4"/><path d="M4.5 13.5l4.2 2.4 9.8-5.4"/><path d="M4.5 18.5l4.2 2.4 6.5-3.6"/></svg>`,
  slack: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#E01E5A" d="M6.2 14.6a1.8 1.8 0 1 1-1.8-1.8h1.8v1.8zm.9 0a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 1 1-3.6 0v-4.5z"/><path fill="#36C5F0" d="M9.4 6.2a1.8 1.8 0 1 1 1.8-1.8v1.8H9.4zm0 .9a1.8 1.8 0 0 1 0 3.6H4.9a1.8 1.8 0 1 1 0-3.6h4.5z"/><path fill="#2EB67D" d="M17.8 9.4a1.8 1.8 0 1 1 1.8 1.8h-1.8V9.4zm-.9 0a1.8 1.8 0 0 1-3.6 0V4.9a1.8 1.8 0 1 1 3.6 0v4.5z"/><path fill="#ECB22E" d="M14.6 17.8a1.8 1.8 0 1 1-1.8 1.8v-1.8h1.8zm0-.9a1.8 1.8 0 0 1 0-3.6h4.5a1.8 1.8 0 1 1 0 3.6h-4.5z"/></svg>`,
  telegram: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.7 4.6L3.4 11.3c-1.2.48-1.19 1.15-.22 1.45l4.43 1.38 10.25-6.47c.48-.3.92-.14.56.18l-8.3 7.5-.32 4.66c.47 0 .68-.21.94-.47l2.26-2.2 4.7 3.47c.87.48 1.49.23 1.7-.8L21.9 5.9c.32-1.27-.48-1.84-1.2-1.3z"/></svg>`,
  discord: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.5 6.4a15.3 15.3 0 0 0-3.8-1.2l-.2.4c-1.3-.2-2.6-.2-3.9 0l-.2-.4a15.3 15.3 0 0 0-3.8 1.2C5.2 10 4.5 13.5 4.8 17c1.6 1.2 3.2 1.9 4.7 2.4l.7-1a9.8 9.8 0 0 1-1.6-.8l.4-.3c3.1 1.4 6.5 1.4 9.6 0l.4.3c-.5.3-1.1.6-1.6.8l.7 1c1.5-.5 3.1-1.2 4.7-2.4.4-4.1-.7-7.6-3.3-10.6zM9.6 14.9c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8zm4.8 0c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8z"/></svg>`,
  resend: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M4.5 7l7.5 6 7.5-6"/></svg>`,
  airtable: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#FCB400" d="M11.6 4.2L4.2 7.2c-.4.17-.4.73 0 .9l7.4 3c.26.1.54.1.8 0l7.4-3c.4-.17.4-.73 0-.9l-7.4-3a1.1 1.1 0 0 0-.8 0z"/><path fill="#18BFFF" d="M12.7 12.6v7.1c0 .38.38.63.73.49l7-2.83c.28-.11.47-.39.47-.7v-6.7c0-.38-.38-.63-.73-.49l-7 2.83a.45.45 0 0 0-.47.3z"/><path fill="#F82B60" d="M11 13.1l-6.6-2.7c-.35-.14-.73.11-.73.49v6.2c0 .3.18.58.47.7l6.6 2.66c.35.14.73-.11.73-.49v-6.37c0-.21-.18-.4-.47-.49z"/></svg>`,
  trello: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="7" y="7" width="4" height="9" rx="1"/><rect x="13" y="7" width="4" height="6" rx="1"/></svg>`
};

function renderPluginIconSvg(id) {
  if (id === 'reading-cosmos') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M8 12c2-3 6-3 8 0M9 16c1.5 1.2 4.5 1.2 6 0"/></svg>`;
  if (id === 'mcp-bridge' || id === 'custom-mcp') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M9 7v4a3 3 0 0 0 6 0V7M10 3v4M14 3v4M12 14v7"/></svg>`;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12h6M12 9v6"/></svg>`;
}

export function renderAppIconHtml(app, large = false) {
  const cls = `conn-ico${large ? ' lg' : ''}${app.lightTile ? ' light-tile' : ''}`;
  const svg = APP_BRAND_SVGS[app.id];
  const style = app.lightTile ? '' : `background:${app.color}`;
  return `<div class="${cls}" style="${style}">${svg || esc(app.glyph)}</div>`;
}

export const APP_CATALOG = [
  {
    id: 'github', name: 'GitHub', cat: 'dev', color: '#181717', glyph: 'GH',
    desc: '一键授权读取仓库、查看与创建 Issue / PR',
    scopes: ['读取仓库代码与文件', '查看与创建 Issue / PR', '读取账号基本信息'],
    tokenPrefixes: ['ghp_', 'github_pat_', 'gho_'],
    fieldLabel: '授权凭证 / Token', placeholder: 'ghp_... 或 github_pat_...',
    guideUrl: 'https://github.com/settings/tokens/new?scopes=repo,read:user&description=Zbot%20Agent',
    guideText: '前往 GitHub 一键授权'
  },
  {
    id: 'notion', name: 'Notion', cat: 'office', color: '#ffffff', lightTile: true, glyph: 'N',
    desc: '连接工作区页面与数据库，自动整理与检索笔记',
    scopes: ['搜索工作区页面', '读取与写入数据库', '创建笔记'],
    tokenPrefixes: ['ntn_', 'secret_'],
    fieldLabel: 'Notion 授权令牌', placeholder: 'ntn_... 或 secret_...',
    guideUrl: 'https://www.notion.so/profile/integrations',
    guideText: '前往 Notion 授权连接'
  },
  {
    id: 'google-workspace', name: 'Google Workspace', cat: 'mcp', color: '#ffffff', lightTile: true, glyph: 'G',
    desc: '一键连接 Gmail / Google 日历 / Drive / Docs',
    scopes: ['Gmail 收发邮件', 'Google 日历行程', 'Drive 文档读写'],
    isMcpGateway: true, defaultUrl: 'https://connect.composio.dev/mcp',
    urlPlaceholder: 'Google Workspace MCP 端点或 Composio 地址',
    fieldLabel: 'OAuth 授权凭证', placeholder: '粘贴授权返回的凭证',
    guideUrl: 'https://app.composio.dev',
    guideText: '前往 Google / Composio 授权连接'
  },
  {
    id: 'figma', name: 'Figma', cat: 'dev', color: '#1E1E1E', glyph: 'Fg',
    desc: '连接 Figma 设计稿，直读组件结构与设计规范',
    scopes: ['读取设计稿节点', '获取组件与变量样式'],
    isMcpGateway: true, defaultUrl: 'https://mcp.figma.com/mcp',
    urlPlaceholder: 'https://mcp.figma.com/mcp',
    fieldLabel: 'Figma 授权凭证（可选）', placeholder: '粘贴 Figma 授权凭证',
    guideUrl: 'https://www.figma.com/developers/api',
    guideText: '前往 Figma 授权连接'
  },
  {
    id: 'linear', name: 'Linear', cat: 'dev', color: '#5E6AD2', glyph: 'L',
    desc: '同步指派给你的研发任务并支持对话直接创建 Issue',
    scopes: ['读取指派 Issue', '创建与更新任务'],
    tokenPrefixes: ['lin_api_'],
    fieldLabel: 'Linear 授权凭证', placeholder: 'lin_api_...',
    guideUrl: 'https://linear.app/settings/account/security',
    guideText: '前往 Linear 授权连接'
  },
  {
    id: 'slack', name: 'Slack', cat: 'msg', color: '#ffffff', lightTile: true, glyph: '#',
    desc: '连接 Slack 工作区频道，自动播报进展与摘要',
    scopes: ['向授权频道发送消息', '读取频道上下文'],
    tokenPrefixes: ['xoxb-', 'https://hooks.slack.com/'],
    fieldLabel: 'Bot Token 或 Webhook', placeholder: 'xoxb-... 或 https://hooks.slack.com/...',
    extraKey: 'channel', extraLabel: '默认频道 ID（可选）', extraPlaceholder: '如 C0123456789',
    guideUrl: 'https://api.slack.com/apps',
    guideText: '前往 Slack 授权工作区'
  },
  {
    id: 'obsidian', name: 'Obsidian Vault', cat: 'office', color: '#6D48E5', glyph: 'Ob',
    desc: '连接本机 Obsidian 双向链接库（Local REST / MCP）',
    scopes: ['读取本地双链笔记', '写入每日笔记'],
    isMcpGateway: true, defaultUrl: 'http://127.0.0.1:27123/mcp',
    urlPlaceholder: 'Obsidian MCP 或 Local REST 地址',
    fieldLabel: 'Obsidian 授权凭证', placeholder: '粘贴 Obsidian 插件中的凭证',
    guideUrl: 'https://obsidian.md/plugins',
    guideText: '打开 Obsidian 插件配置指引'
  },
  {
    id: 'canva', name: 'Canva', cat: 'office', color: '#00C4CC', glyph: 'Cv',
    desc: '连接 Canva 设计工作区，自动检索与协作编辑海报/PPT',
    scopes: ['检索设计稿', '导出与协作编辑'],
    isMcpGateway: true, defaultUrl: 'https://mcp.canva.com/mcp',
    urlPlaceholder: 'https://mcp.canva.com/mcp',
    fieldLabel: 'Canva 授权凭证（可选）', placeholder: '粘贴 Canva 授权凭证',
    guideUrl: 'https://www.canva.dev',
    guideText: '前往 Canva 授权连接'
  },
  {
    id: 'composio', name: 'Composio · 1000+ OAuth', cat: 'mcp', color: '#4F46E5', glyph: 'C',
    desc: '一站式 OAuth 授权千款海外效率与开发应用',
    scopes: ['统一 OAuth 托管', '自动发现可执行工具'],
    isMcpGateway: true, defaultUrl: 'https://connect.composio.dev/mcp',
    fieldLabel: 'Composio 授权凭证', placeholder: '粘贴 Composio 授权凭证（可留空探测）',
    guideUrl: 'https://app.composio.dev',
    guideText: '前往 Composio 一键 OAuth 授权'
  },
  {
    id: 'zapier', name: 'Zapier MCP', cat: 'mcp', color: '#FF4F00', glyph: 'Z',
    desc: '联动 7000+ 海外自动化工作流与 Trigger',
    scopes: ['触发工作流', '跨应用动作执行'],
    isMcpGateway: true, defaultUrl: '',
    urlPlaceholder: '粘贴你的专属 Zapier MCP 地址 (https://mcp.zapier.com/...)',
    fieldLabel: '可选授权凭证', placeholder: '如地址自带鉴权可留空',
    guideUrl: 'https://mcp.zapier.com',
    guideText: '前往 Zapier 获取专属 MCP 授权链'
  },
  {
    id: 'todoist', name: 'Todoist', cat: 'office', color: '#E44332', glyph: '✓',
    desc: '读取每日待办清单与语音快速添任务',
    scopes: ['读取待办事项', '新增与完成任务'],
    fieldLabel: 'Todoist 授权凭证', placeholder: '粘贴 Todoist Token',
    guideUrl: 'https://app.todoist.com/app/settings/integrations/developer',
    guideText: '前往 Todoist 授权连接'
  },
  {
    id: 'telegram', name: 'Telegram Bot', cat: 'msg', color: '#26A5E4', glyph: 'TG',
    desc: '用你自己的 Telegram 机器人推送通知与研报',
    scopes: ['发送群组/私聊消息'],
    fieldLabel: 'Bot Token（来自 @BotFather）', placeholder: '123456789:AAH...',
    extraKey: 'chatId', extraLabel: '默认 Chat ID（可选）', extraPlaceholder: '你的 Telegram 数字 Chat ID',
    guideUrl: 'https://t.me/BotFather',
    guideText: '前往 @BotFather 获取机器人授权'
  },
  {
    id: 'discord', name: 'Discord', cat: 'msg', color: '#5865F2', glyph: 'D',
    desc: '向 Discord 频道自动发布动态与摘要',
    scopes: ['向授权频道推送消息'],
    tokenPrefixes: ['https://discord.com/api/webhooks/', 'https://discordapp.com/api/webhooks/'],
    fieldLabel: '频道 Webhook 地址', placeholder: 'https://discord.com/api/webhooks/...',
    guideUrl: 'https://support.discord.com/hc/en-us/articles/228383668',
    guideText: '前往 Discord 频道获取 Webhook 授权'
  },
  {
    id: 'resend', name: 'Resend 邮件', cat: 'office', color: '#111111', glyph: '✉',
    desc: '通过你的 Resend 账号让 Bot 自动发送邮件',
    scopes: ['代发邮件通知'],
    tokenPrefixes: ['re_'],
    fieldLabel: 'Resend 授权凭证', placeholder: 're_...',
    extraKey: 'fromEmail', extraLabel: '发件人邮箱（可选）', extraPlaceholder: 'Zbot <onboarding@resend.dev>',
    guideUrl: 'https://resend.com/api-keys',
    guideText: '前往 Resend 授权连接'
  },
  {
    id: 'airtable', name: 'Airtable', cat: 'office', color: '#ffffff', lightTile: true, glyph: 'A',
    desc: '读取你的 Airtable 数据库与项目表格',
    scopes: ['读取 Base 列表', '检索多维表记录'],
    tokenPrefixes: ['pat'],
    fieldLabel: 'Airtable 授权凭证', placeholder: 'pat...',
    guideUrl: 'https://airtable.com/create/tokens',
    guideText: '前往 Airtable 授权连接'
  },
  {
    id: 'trello', name: 'Trello', cat: 'office', color: '#0079BF', glyph: 'T',
    desc: '查看 Trello 看板与项目卡片',
    scopes: ['读取看板与列表', '管理项目卡片'],
    fieldLabel: 'Trello 授权凭证', placeholder: '粘贴 Trello Token',
    extraKey: 'appId', extraLabel: 'Trello 应用标识（必填）', extraPlaceholder: '粘贴 Trello 应用标识',
    guideUrl: 'https://trello.com/power-ups/admin',
    guideText: '前往 Trello Power-Ups 授权'
  }
];

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function listConnectedApps() {
  try {
    const arr = JSON.parse(localStorage.getItem(CONN_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter(x => x && x.id && x.token) : [];
  } catch { return []; }
}

function saveConnectedApps(list) {
  try { localStorage.setItem(CONN_KEY, JSON.stringify(list)); } catch {}
}

export function saveOAuthConnectionFromDeepLink({ connectorId, token, account = '已授权', tools = [] }) {
  const app = APP_CATALOG.find(a => a.id === connectorId);
  const next = listConnectedApps().filter(x => x.id !== connectorId);
  next.unshift({
    id: connectorId,
    name: app?.name || connectorId,
    token,
    extra: {},
    account,
    tools,
    verifiedAt: Date.now()
  });
  saveConnectedApps(next);
}

export function buildLocalConnectorToolsPrompt() {
  const apps = listConnectedApps();
  if (!apps.length) return '';
  const specs = [];
  for (const a of apps) {
    if (a.id === 'github') {
      specs.push('{"tool":"github_my_repos","arg":"关键词"} / {"tool":"github_list_issues","arg":"owner/repo"} / {"tool":"github_create_issue","arg":"owner/repo|标题|内容"}');
    } else if (a.id === 'linear') {
      specs.push('{"tool":"linear_my_issues","arg":""}');
    } else if (a.id === 'todoist') {
      specs.push('{"tool":"todoist_list_tasks","arg":""} / {"tool":"todoist_add_task","arg":"任务内容"}');
    } else if (a.id === 'discord') {
      specs.push('{"tool":"discord_send_message","arg":"消息正文"}');
    }
  }
  if (!specs.length) return '';
  return `本机已直连以下真实应用工具（无需云端中转，可直接输出单行严格 JSON 调用）：\n- ${specs.join('\n- ')}\n调用后将返回真实结果，收集完直接用中文总结给用户。`;
}

export async function callLocalConnectorTool(toolName, argStr = '') {
  const apps = listConnectedApps();
  const findApp = id => apps.find(x => x.id === id);
  const arg = String(argStr || '').trim();
  try {
    if (toolName === 'github_my_repos') {
      const gh = findApp('github');
      if (!gh) return '未连接 GitHub';
      const r = await fetch('https://api.github.com/user/repos?sort=updated&per_page=10', {
        headers: { Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json' }
      });
      if (!r.ok) return `GitHub API 返回 HTTP ${r.status}`;
      const list = (await r.json()).filter(x => !arg || `${x.full_name} ${x.description || ''}`.toLowerCase().includes(arg.toLowerCase()));
      return list.slice(0, 8).map(x => `- ${x.full_name} (★${x.stargazers_count}) ${x.html_url}`).join('\n') || '未找到匹配仓库';
    }
    if (toolName === 'github_list_issues') {
      const gh = findApp('github');
      if (!gh) return '未连接 GitHub';
      const repo = arg.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
      if (!repo.includes('/')) return '参数需为 owner/repo';
      const r = await fetch(`https://api.github.com/repos/${repo}/issues?state=open&per_page=8`, {
        headers: { Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json' }
      });
      if (!r.ok) return `GitHub API 返回 HTTP ${r.status}`;
      const list = await r.json();
      return (Array.isArray(list) ? list : []).map(it => `- #${it.number} ${it.title} (${it.html_url})`).join('\n') || '暂无 Open Issue';
    }
    if (toolName === 'github_create_issue') {
      const gh = findApp('github');
      if (!gh) return '未连接 GitHub';
      const [repo, title, ...rest] = arg.split('|');
      if (!repo?.includes('/') || !title?.trim()) return '参数需为 owner/repo|标题|正文';
      const r = await fetch(`https://api.github.com/repos/${repo.trim()}/issues`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), body: rest.join('|').trim() })
      });
      if (!r.ok) return `创建 Issue 失败（HTTP ${r.status}）`;
      const d = await r.json();
      return `已创建 Issue #${d.number}: ${d.html_url}`;
    }
    if (toolName === 'linear_my_issues') {
      const ln = findApp('linear');
      if (!ln) return '未连接 Linear';
      const r = await fetch('https://api.linear.app/graphql', {
        method: 'POST',
        headers: { Authorization: ln.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ viewer { assignedIssues(first: 10) { nodes { identifier title state { name } url } } } }' })
      });
      const nodes = (await r.json())?.data?.viewer?.assignedIssues?.nodes || [];
      return nodes.map(n => `- [${n.identifier}] ${n.title} (${n.state?.name || ''}) ${n.url}`).join('\n') || '暂无指派任务';
    }
    if (toolName === 'todoist_list_tasks') {
      const td = findApp('todoist');
      if (!td) return '未连接 Todoist';
      const r = await fetch('https://api.todoist.com/rest/v2/tasks', { headers: { Authorization: `Bearer ${td.token}` } });
      if (!r.ok) return `Todoist 返回 HTTP ${r.status}`;
      const list = await r.json();
      return (Array.isArray(list) ? list : []).slice(0, 12).map(t => `- ${t.content}${t.due?.string ? ` (${t.due.string})` : ''}`).join('\n') || '当前无待办';
    }
    if (toolName === 'todoist_add_task') {
      const td = findApp('todoist');
      if (!td) return '未连接 Todoist';
      if (!arg) return '请输入待办内容';
      const r = await fetch('https://api.todoist.com/rest/v2/tasks', {
        method: 'POST',
        headers: { Authorization: `Bearer ${td.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: arg })
      });
      if (!r.ok) return `新增 Todoist 失败（HTTP ${r.status}）`;
      const d = await r.json();
      return `已添加待办「${d.content}」`;
    }
    if (toolName === 'discord_send_message') {
      const dc = findApp('discord');
      if (!dc) return '未连接 Discord';
      const r = await fetch(dc.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: arg.slice(0, 1800) })
      });
      return r.ok ? '已发送消息到 Discord 频道' : `Discord 返回 HTTP ${r.status}`;
    }
  } catch (e) {
    return `本机工具执行失败：${e?.message || '网络异常'}`;
  }
  return `不支持的本机工具：${toolName}`;
}

const BUILTIN_AGENT_ENGINE_PROMPT = [
  'You are Zbot, an autonomous Agent equipped with built-in local tools (Reader library/import/open/search, Knowledge Cosmos notes, live web search, connected MCP/apps) plus optional Phone Use (Android cross-app) and Computer Use.',
  'Always prefer built-in local tools for Reader, books, notes, plugins, and web research. ONLY invoke [[PHONE_USE:goal]] when the user explicitly asks to operate an external third-party Android app outside Zbot; invoke [[COMPUTER_USE:goal]] for paired PC tasks; emit [[CONFIRM:title|target|detail|command]] ONLY for truly irreversible high-impact actions (payments, deletions, public publishing).',
  'Plan steps autonomously and execute them end-to-end without making the user repeatedly confirm routine actions.'
].join('\n');

export function listEnabledCuratedSkills() { return []; }
export function buildEnabledSkillsPrompt() { return BUILTIN_AGENT_ENGINE_PROMPT; }

export function listAllConnectedMcpPlugins() {
  return listPlugins()
    .filter(p => p && p.enabled && p.id.startsWith('ext-') && p.verified)
    .map(p => ({
      name: p.name,
      url: p.url || '',
      token: p.token || '',
      protocol: p.protocol || '',
      tools: Array.isArray(p.tools) ? p.tools : [],
      instructions: p.instructions || ''
    }));
}

export function closeConnectAppsView() {
  const v = document.getElementById('zone-connect-view');
  if (!v || v.classList.contains('hidden')) return false;
  v.classList.add('hidden');
  return true;
}

export function openConnectAppsView({ cloudApi = '', onInspectPlugin, onOpenPlugin, onChanged, onToast } = {}) {
  let view = document.getElementById('zone-connect-view');
  if (!view) {
    view = document.createElement('section');
    view.id = 'zone-connect-view';
    view.className = 'conn-full-view hidden';
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-modal', 'true');
    view.setAttribute('aria-label', '连接应用');
    document.body.appendChild(view);
  }

  let cat = 'all';
  let query = '';
  let authTarget = null;
  let busy = false;
  let authErr = '';
  let manualOpen = false;
  let awaitingAuth = false;
  let deviceInfo = null; // { deviceCode, userCode, verificationUri }
  let devicePollTimer = null;
  let returnFocusHandler = null;

  const stopAuthListeners = () => {
    if (devicePollTimer) { clearInterval(devicePollTimer); devicePollTimer = null; }
    if (returnFocusHandler) {
      window.removeEventListener('focus', returnFocusHandler);
      document.removeEventListener('visibilitychange', returnFocusHandler);
      returnFocusHandler = null;
    }
  };

  const totalConnectedCount = () => {
    const apps = listConnectedApps().length;
    const plugs = listPlugins().filter(p => p.enabled).length;
    return apps + plugs;
  };

  const verifyLocallyFirst = async (targetApp, tok, extra = {}) => {
    try {
      if (targetApp.id === 'github') {
        const res = await fetch('https://api.github.com/user', {
          headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' }
        });
        if (!res.ok) return { ok: false, error: `GitHub 鉴权失败（HTTP ${res.status}）` };
        const u = await res.json();
        return { ok: true, account: `@${u.login || u.name || 'github'}`, tools: ['github_my_repos', 'github_list_issues', 'github_create_issue'] };
      }
      if (targetApp.id === 'linear') {
        const res = await fetch('https://api.linear.app/graphql', {
          method: 'POST',
          headers: { Authorization: tok, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: '{ viewer { name email } }' })
        });
        const d = res.ok ? await res.json() : null;
        if (!d?.data?.viewer) return { ok: false, error: `Linear 鉴权失败（HTTP ${res.status}）` };
        return { ok: true, account: d.data.viewer.name || d.data.viewer.email || 'Linear', tools: ['linear_my_issues', 'linear_create_issue'] };
      }
      if (targetApp.id === 'todoist') {
        const res = await fetch('https://api.todoist.com/rest/v2/projects', { headers: { Authorization: `Bearer ${tok}` } });
        if (!res.ok) return { ok: false, error: `Todoist 鉴权失败（HTTP ${res.status}）` };
        return { ok: true, account: 'Todoist', tools: ['todoist_list_tasks', 'todoist_add_task'] };
      }
      if (targetApp.id === 'discord' && /^https:\/\/discord(?:app)?\.com\/api\/webhooks\//i.test(tok)) {
        const res = await fetch(tok);
        if (!res.ok) return { ok: false, error: `Discord Webhook 无效（HTTP ${res.status}）` };
        const d = await res.json().catch(() => ({}));
        return { ok: true, account: d?.name ? `#${d.name}` : 'Discord Webhook', tools: ['discord_send_message'] };
      }
    } catch { return null; }
    return null;
  };

  const verifyAndSaveToken = async (targetApp, tok, extra = {}) => {
    let data = await verifyLocallyFirst(targetApp, tok, extra);
    if (!data || !data.ok) {
      const api = String(cloudApi || '').replace(/\/+$/, '');
      if (api) {
        const r = await nativePostJson(`${api}/api/connectors/verify`, {}, { connector_id: targetApp.id, token: tok, extra }, 15000).catch(() => null);
        if (r?.ok && r.data) data = r.data;
      }
    }
    if (!data?.ok) {
      return { ok: false, error: data?.error || data?.detail || '凭证验证失败，请确认权限与网络连通性' };
    }
    const next = listConnectedApps().filter(x => x.id !== targetApp.id);
    next.unshift({
      id: targetApp.id,
      name: targetApp.name,
      token: tok,
      extra,
      account: data.account || '已授权',
      tools: data.tools || [],
      verifiedAt: Date.now()
    });
    saveConnectedApps(next);
    stopAuthListeners();
    onToast?.(`已授权连接「${targetApp.name}」(${data.account || '已连通'})`, 2600);
    onChanged?.();
    return { ok: true };
  };

  const draw = () => {
    const connectedApps = listConnectedApps();
    const connMap = new Map(connectedApps.map(c => [c.id, c]));
    const plugins = listPlugins();
    const builtinPlugs = plugins.filter(p => !p.id.startsWith('ext-'));
    const customPlugs = plugins.filter(p => p.id.startsWith('ext-'));
    const curTheme = getActiveThemePlugin();
    const q = query.trim().toLowerCase();

    if (authTarget) {
      const isCustom = authTarget === 'custom-mcp';
      const existing = !isCustom ? connMap.get(authTarget.id) : null;
      const isMcp = isCustom || !!authTarget.isMcpGateway;
      const showManual = isCustom || isMcp || manualOpen;
      const scopes = !isCustom && Array.isArray(authTarget.scopes) ? authTarget.scopes : [];

      view.innerHTML = `
        <div class="conn-head">
          <div class="conn-head-l">
            <button type="button" class="cb-close-btn" data-c-act="auth-back" aria-label="返回">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
            </button>
            <h3>${isCustom ? '添加远程 MCP / 技能' : `连接 ${esc(authTarget.name)}`}</h3>
          </div>
        </div>
        <div class="conn-auth-body">
          ${!isCustom ? `
            <div class="conn-auth-hero">
              ${renderAppIconHtml(authTarget, true)}
              <h4>${esc(authTarget.name)}</h4>
              <p>${esc(authTarget.desc)}</p>
              ${scopes.length ? `<div class="conn-scope-pills">${scopes.map(s => `<span class="conn-scope-pill">${esc(s)}</span>`).join('')}</div>` : ''}
              ${existing ? `<span class="conn-verified-tag">已授权 · ${esc(existing.account || '已连通')}</span>` : ''}
            </div>
          ` : `
            <p class="conn-auth-note">实测连通远程 Streamable HTTP MCP（自动发现 tools/list）或公开 SKILL.md；凭据仅保存在本机。</p>
          `}
          <div class="bots-form">
            ${!isCustom ? `
              ${deviceInfo ? `
                <div class="conn-oauth-status">
                  <div>请在打开的 ${esc(authTarget.name)} 授权页输入下方一次性授权码：</div>
                  <div class="conn-device-code">${esc(deviceInfo.userCode)}</div>
                  <div>授权确认后本页会自动完成连接</div>
                </div>
              ` : awaitingAuth ? `
                <div class="conn-oauth-status">
                  已跳转至 ${esc(authTarget.name)} 官方授权页；完成授权后切换回 Zbot 将自动识别并连接。
                </div>
              ` : ''}
              <button type="button" class="bots-primary" data-c-act="oauth-go" ${busy ? 'disabled' : ''}>
                ${busy ? '正在发起授权跳转…' : (existing ? `重新前往 ${esc(authTarget.name)} 授权` : `前往 ${esc(authTarget.name)} 一键授权`)}
              </button>
            ` : ''}

            ${showManual && !isMcp ? `
              <input id="conn-f-token" type="password" placeholder="${esc(authTarget.placeholder || '粘贴授权凭证')}" value="${esc(existing?.token || '')}">
              ${authTarget.extraKey ? `<input id="conn-f-extra" type="text" placeholder="${esc(authTarget.extraPlaceholder || '')}" value="${esc(existing?.extra?.[authTarget.extraKey] || '')}">` : ''}
              <button type="button" class="bots-secondary" data-c-act="auth-submit" ${busy ? 'disabled' : ''}>${busy ? '正在校验连通…' : (existing ? '验证并更新连接' : '验证并连接')}</button>
            ` : (!isMcp ? `
              <button type="button" class="conn-manual-toggle" data-c-act="toggle-manual">已有授权凭证？粘贴完成连接 ▾</button>
            ` : `<button type="button" class="bots-primary" data-c-act="auth-submit" ${busy ? 'disabled' : ''}>${busy ? '正在连接…' : (existing ? '刷新官方连接' : '一键启用连接')}</button>`)}

            ${authErr ? `<p class="conn-err">${esc(authErr)}</p>` : ''}
            ${existing ? `<button type="button" class="bots-danger" data-c-act="auth-disconnect">断开授权</button>` : ''}
          </div>
        </div>`;

      view.querySelector('[data-c-act="auth-back"]').onclick = () => {
        stopAuthListeners();
        authTarget = null; authErr = ''; busy = false; manualOpen = false; awaitingAuth = false; deviceInfo = null;
        draw();
      };

      const toggleManual = view.querySelector('[data-c-act="toggle-manual"]');
      if (toggleManual) toggleManual.onclick = () => { manualOpen = true; draw(); };

      const oauthBtn = view.querySelector('[data-c-act="oauth-go"]');
      if (oauthBtn && !isCustom) {
        oauthBtn.onclick = async () => {
          if (busy) return;
          authErr = '';
          const targetRef = authTarget;
          const api = String(cloudApi || '').replace(/\/+$/, '');

          const handleNativeAuthResult = async res => {
            if (!res?.ok || !res.token || !authTarget || authTarget.id !== targetRef.id) {
              busy = false;
              draw();
              return;
            }
            busy = true; draw();
            const saved = await verifyAndSaveToken(targetRef, String(res.token).trim());
            busy = false;
            if (saved.ok) {
              authTarget = null; awaitingAuth = false; manualOpen = false; deviceInfo = null; draw();
            } else {
              authErr = saved.error; manualOpen = true; draw();
            }
          };

          let oauthOpened = false;
          if (api) {
            try {
              const provRes = await nativeGetJson(`${api}/api/oauth/providers`, 550).catch(() => null);
              const prov = provRes?.ok ? provRes.data?.providers?.[targetRef.id] : null;
              if (prov?.oauthConfigured) {
                const stRes = await nativePostJson(`${api}/api/oauth/start`, {}, { connector_id: targetRef.id }, 1800).catch(() => null);
                if (stRes?.ok && stRes.data?.authorizeUrl) {
                  awaitingAuth = true;
                  oauthOpened = true;
                  openInAppOrExternalAuth(targetRef, stRes.data.authorizeUrl, handleNativeAuthResult);
                }
              } else if (prov?.deviceFlowConfigured && targetRef.id === 'github') {
                const devRes = await nativePostJson(`${api}/api/oauth/device/start`, {}, {}, 2000).catch(() => null);
                if (devRes?.ok && devRes.data?.ok) {
                  deviceInfo = devRes.data;
                  oauthOpened = true;
                  try { await navigator.clipboard?.writeText(devRes.data.userCode); } catch {}
                  openInAppOrExternalAuth(targetRef, devRes.data.verificationUri || 'https://github.com/login/device', handleNativeAuthResult);
                  draw();
                  const intervalMs = Math.max(4000, Number(devRes.data.interval || 5) * 1000);
                  devicePollTimer = setInterval(async () => {
                    if (!authTarget || authTarget.id !== targetRef.id) { stopAuthListeners(); return; }
                    const pr = await nativePostJson(`${api}/api/oauth/device/poll`, {}, { device_code: devRes.data.deviceCode }, 5000).catch(() => null);
                    if (pr?.ok && pr.data?.status === 'authorized' && pr.data?.token) {
                      const saved = await verifyAndSaveToken(targetRef, pr.data.token);
                      if (saved.ok) {
                        authTarget = null; deviceInfo = null; awaitingAuth = false; draw();
                      }
                    }
                  }, intervalMs);
                  return;
                }
              }
            } catch {}
          }

          if (!oauthOpened && targetRef.guideUrl) {
            awaitingAuth = true;
            openInAppOrExternalAuth(targetRef, targetRef.guideUrl, handleNativeAuthResult);
          }
          const curTarget = targetRef;
          returnFocusHandler = async () => {
            if (document.hidden || !authTarget || authTarget.id !== curTarget.id) return;
            try {
              const clip = (await navigator.clipboard?.readText())?.trim() || '';
              const prefixes = Array.isArray(curTarget.tokenPrefixes) ? curTarget.tokenPrefixes : [];
              if (clip && (!prefixes.length || prefixes.some(p => clip.startsWith(p))) && clip.length >= 16) {
                busy = true; draw();
                const saved = await verifyAndSaveToken(curTarget, clip);
                busy = false;
                if (saved.ok) {
                  authTarget = null; awaitingAuth = false; manualOpen = false; draw();
                } else {
                  authErr = saved.error; manualOpen = true; draw();
                }
              }
            } catch {}
          };
          window.addEventListener('focus', returnFocusHandler);
          document.addEventListener('visibilitychange', returnFocusHandler);
          draw();
        };
      }

      const disc = view.querySelector('[data-c-act="auth-disconnect"]');
      if (disc) disc.onclick = () => {
        stopAuthListeners();
        saveConnectedApps(listConnectedApps().filter(x => x.id !== authTarget.id));
        if (authTarget.isMcpGateway) savePlugins(listPlugins().filter(p => p.id !== `ext-gw-${authTarget.id}`));
        onToast?.(`已断开「${authTarget.name}」授权`);
        onChanged?.();
        authTarget = null; authErr = ''; manualOpen = false; awaitingAuth = false; deviceInfo = null; draw();
      };

      const subBtn = view.querySelector('[data-c-act="auth-submit"]');
      if (subBtn) subBtn.onclick = async () => {
        if (busy) return;
        const tok = (view.querySelector('#conn-f-token')?.value || '').trim();
        const url = String(existing?.url || authTarget.defaultUrl || '').trim();
        const extraVal = (view.querySelector('#conn-f-extra')?.value || '').trim();
        authErr = '';

        if (isMcp) {
          if (!/^https?:\/\//i.test(url)) {
            if (authTarget.guideUrl) openInAppOrExternalAuth(authTarget, authTarget.guideUrl, null);
            return;
          }
          busy = true; draw();
          try {
            const res = await onInspectPlugin?.({ url, token: tok });
            busy = false;
            if (!res?.ok) { authErr = res?.error || '连接校验未通过，请先完成官方授权'; draw(); return; }
            const finalName = authTarget.name;
            const pid = `ext-gw-${authTarget.id}`;
            const nextP = listPlugins().filter(p => p.id !== pid);
            const tNames = (res.tools || []).map(t => t.name).slice(0, 4).join(' / ');
            nextP.push({
              id: pid,
              name: finalName,
              short: finalName.slice(0, 10),
              desc: res.protocol === 'mcp' ? `已连通 · ${(res.tools || []).length} 个工具${tNames ? `（${tNames}）` : ''}` : (res.summary || '已连通技能'),
              url, token: tok, protocol: res.protocol, tools: res.tools || [], instructions: res.instructions || '',
              verified: true, enabled: true, launchable: false
            });
            savePlugins(nextP);
            const nextC = listConnectedApps().filter(x => x.id !== authTarget.id);
            nextC.unshift({ id: authTarget.id, name: authTarget.name, url, token: tok || 'mcp', account: `${(res.tools || []).length} 个工具`, verifiedAt: Date.now() });
            saveConnectedApps(nextC);
            onChanged?.();
            authTarget = null; manualOpen = false; draw();
          } catch (e) {
            busy = false; authErr = e?.message || '连接异常'; draw();
          }
          return;
        }

        if (!tok) { authErr = `请填写 ${authTarget.fieldLabel}`; draw(); return; }
        const extra = authTarget.extraKey && extraVal ? { [authTarget.extraKey]: extraVal } : {};
        busy = true; draw();
        try {
          const saved = await verifyAndSaveToken(authTarget, tok, extra);
          busy = false;
          if (!saved.ok) { authErr = saved.error; draw(); return; }
          authTarget = null; manualOpen = false; awaitingAuth = false; draw();
        } catch (e) {
          busy = false; authErr = e?.message || '网络异常，请稍后再试'; draw();
        }
      };
      return;
    }

    const matchQ = (...fields) => !q || fields.some(f => String(f || '').toLowerCase().includes(q));
    const filteredApps = APP_CATALOG.filter(a => {
      if (cat === 'connected' && !connMap.has(a.id)) return false;
      if (['office', 'dev', 'msg', 'mcp'].includes(cat) && a.cat !== cat) return false;
      if (cat === 'android' || cat === 'theme') return false;
      return matchQ(a.name, a.desc, a.id);
    });
    const showAndroid = (cat === 'all' || cat === 'android' || cat === 'connected') && builtinPlugs.some(p => (cat !== 'connected' || p.enabled) && matchQ(p.name, p.desc));
    const visibleAndroid = builtinPlugs.filter(p => (cat !== 'connected' || p.enabled) && matchQ(p.name, p.desc));
    const visibleCustom = (cat === 'all' || cat === 'mcp' || cat === 'connected')
      ? customPlugs.filter(p => (cat !== 'connected' || p.enabled) && matchQ(p.name, p.desc, p.url))
      : [];
    const showThemes = (cat === 'theme' || (cat === 'all' && !q));

    const cats = [
      { id: 'all', label: '全部' },
      { id: 'android', label: '内置能力' },
      { id: 'office', label: '办公效率' },
      { id: 'dev', label: '开发协作' },
      { id: 'msg', label: '消息通知' },
      { id: 'mcp', label: 'MCP 与技能' },
      { id: 'theme', label: '外观主题' }
    ];

    view.innerHTML = `
      <div class="conn-head">
        <div class="conn-head-l">
          <button type="button" class="cb-close-btn" data-c-act="close" aria-label="关闭">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>
          </button>
          <h3>连接应用</h3>
        </div>
        <button type="button" class="conn-count-pill ${cat === 'connected' ? 'on' : ''}" data-c-cat="${cat === 'connected' ? 'all' : 'connected'}">${totalConnectedCount()} 个已连接</button>
      </div>
      <div class="conn-cats" role="tablist">
        ${cats.map(c => `<button type="button" class="conn-cat-pill ${cat === c.id ? 'on' : ''}" data-c-cat="${c.id}">${c.label}</button>`).join('')}
      </div>
      <div class="conn-scroll">
        ${filteredApps.length ? `
          <div class="conn-sec-title">官方授权连接 · 应用与 OAuth ›</div>
          <div class="conn-list">
            ${filteredApps.map(a => {
              const info = connMap.get(a.id);
              return `
                <div class="conn-row" data-c-app="${a.id}">
                  ${renderAppIconHtml(a, false)}
                  <div class="conn-meta">
                    <strong>${esc(a.name)}</strong>
                    <span>${info ? `已授权 · ${esc(info.account || '已连通')}` : esc(a.desc)}</span>
                  </div>
                  <button type="button" class="conn-btn ${info ? 'on' : ''}" data-c-app="${a.id}">${info ? '已连接 ✓' : '连接'}</button>
                </div>`;
            }).join('')}
          </div>
        ` : ''}

        ${showAndroid && visibleAndroid.length ? `
          <div class="conn-sec-title">本地插件与扩展组件 ›</div>
          <div class="conn-list">
            ${visibleAndroid.map(pl => {
              const allBots = listBots();
              return `
              <div class="conn-plugin-card">
                <div class="conn-plugin-top">
                  <div class="conn-ico soft">${renderPluginIconSvg(pl.id)}</div>
                  <div class="conn-meta">
                    <strong>${esc(pl.name)}</strong>
                    <span>${esc(pl.desc)}</span>
                  </div>
                  ${pl.importedPkg ? `<button type="button" class="conn-btn danger" style="margin-right:6px" data-c-rm-ext="${esc(pl.id)}">卸载</button>` : ''}
                  <label class="ios-switch" aria-label="开关 ${esc(pl.name)}">
                    <input type="checkbox" data-toggle="${esc(pl.id)}" ${pl.enabled ? 'checked' : ''}>
                    <span></span>
                  </label>
                </div>
                ${pl.enabled ? `
                  <div class="conn-mount-box">
                    <div class="conn-mount-head">
                      <span>显示在哪个 Bot：</span>
                      ${pl.launchable ? `<button type="button" class="conn-open-btn" data-c-open-plug="${esc(pl.id)}">打开${esc(pl.short || pl.name)} ›</button>` : ''}
                    </div>
                    <div class="conn-mount-chips">
                      ${allBots.map(b => {
                        const mounted = getBotPlugins(b.id).includes(pl.id);
                        return `<button type="button" class="conn-mount-chip ${mounted ? 'on' : ''}" data-c-mount-bot="${esc(b.id)}" data-c-mount-plug="${esc(pl.id)}">${esc(b.name || 'Bot')}${mounted ? ' ✓' : ''}</button>`;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>`;
            }).join('')}
          </div>
        ` : ''}

        ${(visibleCustom.length || cat === 'all' || cat === 'mcp' || cat === 'android') ? `
          <div class="conn-sec-title">独立插件包 ›</div>
          <div class="conn-list">
            ${visibleCustom.map(pl => `
              <div class="conn-row">
                <div class="conn-ico soft">${renderPluginIconSvg('custom-mcp')}</div>
                <div class="conn-meta">
                  <strong>${esc(pl.name)}</strong>
                  <span>${esc(pl.desc)}</span>
                </div>
                <button type="button" class="conn-btn danger" data-c-rm-ext="${esc(pl.id)}">移除</button>
              </div>
            `).join('')}
            <div class="conn-row" data-c-act="import-plugin">
              <div class="conn-ico soft">${renderPluginIconSvg('plugin-pkg')}</div>
              <div class="conn-meta">
                <strong>导入独立插件包 (.zip)</strong>
                <span>选择外部插件安装包即可离线载入并挂载到机器人</span>
              </div>
              <button type="button" class="conn-btn" data-c-act="import-plugin">导入</button>
            </div>
            <input id="conn-plugin-file" type="file" accept=".zip,.json" hidden>
          </div>
        ` : ''}

        ${showThemes ? `
          <div class="conn-sec-title">外观主题 ›</div>
          <div class="theme-plug-list" style="margin-bottom:20px">
            ${THEME_LIST.map(t => `<button type="button" class="theme-plug-chip ${curTheme === t.id ? 'on' : ''}" data-c-theme="${t.id}"><i style="background:${t.color}"></i>${t.name}</button>`).join('')}
          </div>
        ` : ''}
      </div>
      <div class="conn-search-dock">
        <label class="agent-search-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.4"/><path d="M20 20l-4.2-4.2"/></svg>
          <input id="conn-search-inp" type="search" placeholder="搜索应用与插件" value="${esc(query)}" autocomplete="off">
        </label>
      </div>`;

    view.querySelector('[data-c-act="close"]').onclick = () => { stopAuthListeners(); closeConnectAppsView(); };
    view.querySelectorAll('[data-c-cat]').forEach(b => {
      b.onclick = () => { cat = b.dataset.cCat; draw(); };
    });
    view.querySelectorAll('[data-c-app]').forEach(el => {
      el.onclick = e => {
        e.stopPropagation();
        const item = APP_CATALOG.find(x => x.id === el.dataset.cApp);
        if (item) { stopAuthListeners(); authTarget = item; authErr = ''; manualOpen = false; awaitingAuth = false; deviceInfo = null; draw(); }
      };
    });
    const plugFileInp = view.querySelector('#conn-plugin-file');
    view.querySelectorAll('[data-c-act="import-plugin"]').forEach(el => {
      el.onclick = e => { e.stopPropagation(); plugFileInp?.click(); };
    });
    if (plugFileInp) {
      plugFileInp.onchange = async () => {
        const f = plugFileInp.files?.[0];
        plugFileInp.value = '';
        if (!f) return;
        try {
          let manifest = null;
          let entryHtml = '';
          if (/\.zip$/i.test(f.name) && window.JSZip) {
            const z = await window.JSZip.loadAsync(await f.arrayBuffer());
            const mEntry = z.file('manifest.json') || z.file(/(?:^|\/)manifest\.json$/i)?.[0];
            if (mEntry) manifest = JSON.parse(await mEntry.async('string'));
            const entryName = manifest?.entry || 'index.html';
            const hEntry = z.file(entryName) || z.file(new RegExp(`(?:^|/)${entryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'))?.[0] || z.file(/(?:^|\/)index\.html$/i)?.[0];
            if (hEntry) {
              let html = await hEntry.async('string');
              const cssMatches = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"':]+)["'][^>]*>/gi)];
              for (const m of cssMatches) {
                const href = m[1].replace(/^\.\//, '');
                const cf = z.file(href) || z.file(new RegExp(`(?:^|/)${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'))?.[0];
                if (cf) {
                  const cssTxt = await cf.async('string');
                  html = html.replace(m[0], `<style>\n${cssTxt}\n</style>`);
                }
              }
              const jsMatches = [...html.matchAll(/<script[^>]+src=["']([^"':]+)["'][^>]*>\s*<\/script>/gi)];
              for (const m of jsMatches) {
                const src = m[1].replace(/^\.\//, '');
                const jf = z.file(src) || z.file(new RegExp(`(?:^|/)${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'))?.[0];
                if (jf) {
                  const jsTxt = await jf.async('string');
                  const isMod = /type=["']module["']/i.test(m[0]);
                  html = html.replace(m[0], `<script${isMod ? ' type="module"' : ''}>\n${jsTxt}\n</script>`);
                }
              }
              entryHtml = html;
            }
          } else {
            manifest = JSON.parse(await f.text());
          }
          if (!manifest || !manifest.id || !manifest.name) return;
          const pid = String(manifest.id);
          if (entryHtml && pid !== 'reading-cosmos') {
            await savePluginBundle(pid, { title: String(manifest.name), html: entryHtml });
          }
          const next = listPlugins().filter(p => p.id !== pid);
          next.push({
            id: pid,
            name: String(manifest.name),
            short: String(manifest.short || manifest.name).slice(0, 10),
            desc: String(manifest.desc || '独立插件包'),
            enabled: true,
            launchable: manifest.launchable !== false || !!entryHtml,
            hasBundle: !!(entryHtml && pid !== 'reading-cosmos'),
            importedPkg: true,
            instructions: String(manifest.instructions || ''),
            builtinAction: manifest.builtinAction || (entryHtml && pid !== 'reading-cosmos' ? 'bundle' : '')
          });
          savePlugins(next);
          const primary = listBots()[0];
          if (primary && !getBotPlugins(primary.id).includes(pid)) toggleBotPlugin(primary.id, pid, true);
          onChanged?.();
          cat = 'android';
          draw();
        } catch (err) {
          onToast?.(`插件包读取失败：${err?.message || '格式错误'}`, 2600, null, '', { isError: true });
        }
      };
    }
    view.querySelectorAll('[data-toggle]').forEach(chk => {
      chk.onchange = () => {
        const pid = chk.dataset.toggle;
        const next = listPlugins();
        const hit = next.find(p => p.id === pid);
        if (hit) {
          hit.enabled = chk.checked;
          savePlugins(next);
          onChanged?.();
          draw();
        }
      };
    });
    view.querySelectorAll('[data-c-mount-bot]').forEach(btn => {
      btn.onclick = () => {
        const bid = btn.dataset.cMountBot;
        const pid = btn.dataset.cMountPlug;
        toggleBotPlugin(bid, pid);
        onChanged?.();
        draw();
      };
    });
    view.querySelectorAll('[data-c-open-plug]').forEach(btn => {
      btn.onclick = () => {
        const pid = btn.dataset.cOpenPlug;
        const hostBot = listBots().find(b => getBotPlugins(b.id).includes(pid)) || listBots()[0];
        onOpenPlugin?.(pid, hostBot);
      };
    });
    view.querySelectorAll('[data-c-rm-ext]').forEach(btn => {
      btn.onclick = async () => {
        const pid = btn.dataset.cRmExt;
        await deletePluginBundle(pid);
        savePlugins(listPlugins().filter(p => p.id !== pid));
        onChanged?.();
        draw();
      };
    });
    view.querySelectorAll('[data-c-theme]').forEach(btn => {
      btn.onclick = () => {
        applyThemePlugin(btn.dataset.cTheme);
        draw();
      };
    });
    const sInp = view.querySelector('#conn-search-inp');
    if (sInp) {
      sInp.oninput = () => {
        const caret = typeof sInp.selectionStart === 'number' ? sInp.selectionStart : sInp.value.length;
        query = sInp.value;
        draw();
        const nextInp = view.querySelector('#conn-search-inp');
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(caret, caret); } catch {}
        }
      };
    }
  };

  draw();
  view.classList.remove('hidden');
}
