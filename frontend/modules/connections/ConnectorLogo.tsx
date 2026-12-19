import React, { useEffect, useState } from 'react';
import {
  getConnectorById,
  resolveConnectorForDriver,
  type ConnectorSpec,
} from '../../shared/connectorRegistry';
import { getDriverIconEntry } from '../../src/drivers/iconsManifest';

interface ConnectorLogoProps {
  connectorId?: string;
  driverId?: string;
  nameHint?: string;
  darkMode?: boolean;
  size?: number;
  className?: string;
}

export const ConnectorLogo: React.FC<ConnectorLogoProps> = ({
  connectorId,
  driverId,
  nameHint,
  darkMode = false,
  size = 24,
  className = '',
}) => {
  const spec: ConnectorSpec =
    (connectorId ? getConnectorById(connectorId) : undefined) ||
    resolveConnectorForDriver(driverId, nameHint);

  const manifestEntry = getDriverIconEntry(spec.id);
  const assetSrc = manifestEntry?.assetPath;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [assetSrc]);

  const showImg = Boolean(assetSrc) && !imgFailed;

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-lg overflow-hidden select-none aspect-square ${
        darkMode
          ? 'bg-slate-100/95 ring-1 ring-slate-600/60 shadow-2xs'
          : 'bg-white ring-1 ring-slate-200/90 shadow-2xs'
      } ${className}`}
      style={{ width: size, height: size }}
      title={`${spec.name} · ${spec.typeLabel}`}
      data-driver-id={spec.id}
      data-logo-theme={darkMode ? spec.logo_dark : spec.logo_light}
    >
      {showImg ? (
        <img
          src={assetSrc}
          alt={spec.name}
          onError={() => setImgFailed(true)}
          draggable={false}
          className="w-[74%] h-[74%] object-contain"
        />
      ) : (
        <span
          aria-label={spec.name}
          className="w-[82%] h-[82%] rounded flex items-center justify-center font-mono font-bold tracking-tight text-slate-700 bg-slate-100 border border-slate-300"
          style={{ fontSize: Math.max(8, Math.round(size * 0.28)) }}
        >
          {spec.shortName.slice(0, 4).toUpperCase()}
        </span>
      )}
    </span>
  );
};
