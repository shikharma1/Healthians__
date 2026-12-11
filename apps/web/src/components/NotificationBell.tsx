'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, formatDateTime } from '@healthians/ui';
import { Bell, CheckCheck } from 'lucide-react';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = async () => {
    try {
      const res = await api.getNotifications();
      setItems(Array.isArray(res.items) ? res.items : []);
      setUnreadCount(res.unreadCount || 0);
    } catch {
      // Ignore transient load errors
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleOpenToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };

  const handleItemClick = async (item: NotificationItem) => {
    if (!item.readAt) {
      await api.markNotificationRead(item.id).catch(() => {});
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, readAt: new Date().toISOString() } : x)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    setOpen(false);
    if (item.link) router.push(item.link);
  };

  const handleMarkAll = async () => {
    await api.markAllNotificationsRead().catch(() => {});
    setItems((prev) => prev.map((x) => ({ ...x, readAt: x.readAt || new Date().toISOString() })));
    setUnreadCount(0);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleOpenToggle}
        className="relative p-2 rounded-full hover:bg-surface-tertiary transition-colors"
        aria-label="Notifications"
      >
        <Bell className="h-5 w-5 text-text-secondary" />
        {unreadCount > 0 && (
          <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-[10px] font-medium text-white flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-xl border border-border-primary bg-surface-primary shadow-strong z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border-primary">
            <span className="text-sm font-semibold text-text-primary">Notifications</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                className="flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border-primary">
            {items.length === 0 ? (
              <p className="p-4 text-center text-sm text-text-tertiary">No notifications yet.</p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`w-full text-left px-4 py-3 hover:bg-surface-secondary transition-colors ${
                    !item.readAt ? 'bg-primary-50/40 dark:bg-primary-900/10' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-text-primary">{item.title}</p>
                    {!item.readAt && <span className="h-2 w-2 rounded-full bg-primary flex-shrink-0" />}
                  </div>
                  <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{item.message}</p>
                  <p className="text-[11px] text-text-tertiary mt-1">
                    {formatDateTime(item.createdAt)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
