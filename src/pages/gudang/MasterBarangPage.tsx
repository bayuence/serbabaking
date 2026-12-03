import { BarangPage } from '../BarangPage';
import type { User } from '../../types/models';

interface MasterBarangPageProps {
  user: User;
}

/**
 * Master Barang — sinkron dengan sheet "Master Barang"
 * Menyediakan katalog produk, barcode Pcs & Dus, harga beli/jual, dan CRUD admin.
 */
export function MasterBarangPage({ user }: MasterBarangPageProps) {
  return <BarangPage user={user} adminMode />;
}
