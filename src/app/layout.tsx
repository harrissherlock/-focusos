import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'FocusOS | 个人工作台', description: '个人目标、任务与时间管理' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}

