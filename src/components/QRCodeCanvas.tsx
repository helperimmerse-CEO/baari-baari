import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

export const QRCodeCanvas: React.FC<{ value: string; size?: number; className?: string }> = ({
  value,
  size = 180,
  className = '',
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    QRCode.toCanvas(ref.current, value, { width: size, margin: 2, color: { dark: '#1C1917', light: '#FFFFFF' } });
  }, [value, size]);
  return <canvas ref={ref} className={className} />;
};
