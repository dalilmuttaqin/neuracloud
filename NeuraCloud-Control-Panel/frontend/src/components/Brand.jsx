import mark from '../assets/brand/neuracloud-mark.webp';
import { cx } from '../utils/format.js';

/** Potongan lambang dari file logo resmi, tanpa perubahan warna atau bentuk. */
export const Mark = ({ className = 'size-10' }) => <img src={mark} alt="" width="512" height="512" className={cx('rounded-[28%] shadow-clay-sm', className)} />;
export const Brand = ({ light, className, markClass }) => <span className={cx('inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight', light ? 'text-white' : 'text-ink', className)}><Mark className={markClass} />NeuraCloud</span>;
export const LoadingScreen = () => <div role="status" className="grid min-h-dvh place-items-center bg-snow"><div className="flex flex-col items-center gap-5"><Mark className="size-20 animate-pulse" /><span className="text-sm font-semibold text-ink-3">Memuat panel</span></div></div>;
