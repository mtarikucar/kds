import { useState } from 'react';
import QRMenuLayout, { MenuData } from './QRMenuLayout';
import QRMenuContent from '../../components/qr-menu/QRMenuContent';

const QRMenuPage = () => {
  const [menuData, setMenuData] = useState<MenuData | null>(null);

  return (
    <QRMenuLayout currentPage="menu" onMenuDataLoaded={setMenuData}>
      {menuData && (
        <QRMenuContent
          categories={menuData.categories}
          settings={menuData.settings}
          tenant={menuData.tenant}
          enableCustomerOrdering={menuData.enableCustomerOrdering}
          collections={menuData.collections}
        />
      )}
    </QRMenuLayout>
  );
};

export default QRMenuPage;
