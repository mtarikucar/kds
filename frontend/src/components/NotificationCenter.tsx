import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useNotifications, useMarkAsRead, useMarkAllAsRead } from '../features/notifications/notificationsApi';
import Button from './ui/Button';

const NotificationCenter = () => {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const { data: notifications = [], isLoading } = useNotifications();
  const { mutate: markAsRead } = useMarkAsRead();
  const { mutate: markAllAsRead } = useMarkAllAsRead();

  const unreadCount = notifications.filter((n: any) => !n.readBy || n.readBy.length === 0).length;

  const handleNotificationClick = (notification: any) => {
    if (!notification.readBy || notification.readBy.length === 0) {
      markAsRead(notification.id);
    }

    // Reservation notifications deep-link to the admin reservations
    // screen. New rows carry data.action='view_reservations'; the
    // data.type fallback covers rows created before that field shipped.
    if (
      notification.data?.action === 'view_reservations' ||
      notification.data?.type === 'new_reservation'
    ) {
      setIsOpen(false);
      navigate('/admin/reservations');
      return;
    }

    // Handle notification actions
    if (notification.data?.action) {
      switch (notification.data.action) {
        case 'EMAIL_VERIFICATION_REQUIRED':
          setIsOpen(false);
          navigate('/profile');
          break;
        // Add more action handlers as needed
        default:
          break;
      }
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'ORDER':
        return '🛒';
      case 'RESERVATION':
        return '📅';
      case 'STOCK':
        return '📦';
      case 'WARNING':
        return '⚠️';
      case 'ERROR':
        return '❌';
      case 'SUCCESS':
        return '✅';
      default:
        return '🔔';
    }
  };

  return (
    <div className="relative">
      {/* Notification Bell */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 text-slate-600 hover:text-slate-900 focus:outline-none"
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute top-0 right-0 inline-flex items-center justify-center px-2 py-1 text-xs font-bold leading-none text-white transform translate-x-1/2 -translate-y-1/2 bg-red-600 rounded-full">
            {unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown - Responsive */}
      {isOpen && (
        <>
          {/* Mobile Overlay */}
          <div
            className="fixed inset-0 bg-black/20 z-40 md:hidden"
            onClick={() => setIsOpen(false)}
          />

          {/* Notification Panel */}
          <div className="fixed inset-x-4 top-16 md:absolute md:inset-auto md:right-0 md:top-auto md:mt-2 md:w-80 bg-white rounded-lg shadow-lg border border-slate-200 z-50 max-h-[80vh] md:max-h-[70vh] flex flex-col">
            <div className="p-3 md:p-4 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
              <h3 className="font-semibold text-slate-900 text-sm md:text-base">{t('header.notifications')}</h3>
              {unreadCount > 0 && (
                <button
                  onClick={() => markAllAsRead()}
                  className="text-xs md:text-sm text-blue-600 hover:text-blue-700"
                >
                  {t('header.markAllAsRead')}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {isLoading ? (
                <div className="p-4 text-center text-slate-500">{t('app.loading')}</div>
              ) : notifications.length === 0 ? (
                <div className="p-6 md:p-8 text-center text-slate-500">
                  <p className="text-sm md:text-base">{t('header.noNotifications')}</p>
                </div>
              ) : (
                notifications.map((notification: any) => {
                  const isRead = notification.readBy && notification.readBy.length > 0;
                  return (
                    <div
                      key={notification.id}
                      onClick={() => handleNotificationClick(notification)}
                      className={`p-3 md:p-4 border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors ${!isRead ? 'bg-blue-50' : ''
                        }`}
                    >
                      <div className="flex items-start gap-2 md:gap-3">
                        <span className="text-lg md:text-2xl flex-shrink-0">{getNotificationIcon(notification.type)}</span>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-slate-900 text-sm md:text-base truncate">{notification.title}</p>
                          <p className="text-xs md:text-sm text-slate-600 mt-1 line-clamp-2">{notification.message}</p>
                          <p className="text-xs text-slate-400 mt-1">
                            {new Date(notification.createdAt).toLocaleString()}
                          </p>
                        </div>
                        {!isRead && (
                          <div className="w-2 h-2 bg-blue-600 rounded-full flex-shrink-0 mt-1"></div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-slate-200 text-center flex-shrink-0">
              <button
                onClick={() => setIsOpen(false)}
                className="text-sm text-slate-600 hover:text-slate-900 py-1 px-4"
              >
                {t('app.close')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default NotificationCenter;
