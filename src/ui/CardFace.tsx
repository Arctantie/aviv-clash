import React, { useEffect, useState } from 'react';
import type { CardDef } from '../engine/types';

interface CardFaceProps {
  card: CardDef;
  selected?: boolean;
  affordable?: boolean;
  compact?: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onClick?: () => void;
}

function ArchetypeVectorIcon({ style }: { style: CardDef['puppetStyle'] }) {
  switch (style) {
    case 'tank':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <path d="M32 10 L52 18 V33 C52 46 42 54 32 58 C22 54 12 46 12 33 V18 Z" fill="rgba(255,255,255,0.92)" stroke="#1e293b" strokeWidth="4.5" strokeLinejoin="round" />
          <path d="M32 16 V51" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" opacity="0.28" />
          <path d="M19 31 H45" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" opacity="0.28" />
        </svg>
      );
    case 'fighter':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <path d="M48 12 L52 16 L28 42 L22 36 Z" fill="rgba(255,255,255,0.95)" stroke="#1e293b" strokeWidth="4" strokeLinejoin="round" />
          <path d="M16 32 L32 48" stroke="#fde047" strokeWidth="6" strokeLinecap="round" />
          <path d="M14 50 L24 40" stroke="#78350f" strokeWidth="6" strokeLinecap="round" />
        </svg>
      );
    case 'swarm':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <circle cx="22" cy="24" r="9" fill="rgba(255,255,255,0.92)" stroke="#1e293b" strokeWidth="4" />
          <circle cx="42" cy="24" r="9" fill="rgba(255,255,255,0.92)" stroke="#1e293b" strokeWidth="4" />
          <circle cx="32" cy="40" r="10" fill="#fde047" stroke="#1e293b" strokeWidth="4" />
        </svg>
      );
    case 'ranged':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <circle cx="32" cy="32" r="18" fill="rgba(255,255,255,0.25)" stroke="rgba(255,255,255,0.95)" strokeWidth="4.5" />
          <circle cx="32" cy="32" r="8" fill="#fde047" stroke="#1e293b" strokeWidth="3.5" />
          <path d="M32 8 V20 M32 44 V56 M8 32 H20 M44 32 H56" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    case 'splasher':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <circle cx="32" cy="24" r="13" fill="#fde047" stroke="#1e293b" strokeWidth="4" />
          <circle cx="27" cy="19" r="4" fill="#ffffff" />
          <path d="M32 37 L24 54 H40 Z" fill="rgba(255,255,255,0.9)" stroke="#1e293b" strokeWidth="4" strokeLinejoin="round" />
        </svg>
      );
    case 'flyer':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <path d="M8 26 C18 14 28 24 32 32 C36 24 46 14 56 26 C52 38 40 42 32 38 C24 42 12 38 8 26 Z" fill="rgba(255,255,255,0.95)" stroke="#1e293b" strokeWidth="4" strokeLinejoin="round" />
          <circle cx="32" cy="30" r="8" fill="#fde047" stroke="#1e293b" strokeWidth="3.5" />
        </svg>
      );
    case 'building':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <rect x="16" y="28" width="32" height="22" rx="6" fill="rgba(255,255,255,0.92)" stroke="#1e293b" strokeWidth="4" />
          <rect x="26" y="14" width="24" height="14" rx="5" fill="#fde047" stroke="#1e293b" strokeWidth="4" />
          <circle cx="32" cy="39" r="6" fill="#334155" />
        </svg>
      );
    case 'spell':
      return (
        <svg viewBox="0 0 64 64" className="card-svg-icon" aria-hidden="true">
          <path d="M12 12 L28 26" stroke="#fde047" strokeWidth="6" strokeLinecap="round" />
          <path d="M22 10 L36 22" stroke="#fef08a" strokeWidth="4" strokeLinecap="round" />
          <circle cx="36" cy="38" r="15" fill="#fef08a" stroke="#1e293b" strokeWidth="4.5" />
          <circle cx="32" cy="34" r="5" fill="#ffffff" />
        </svg>
      );
  }
}

export const CardFace: React.FC<CardFaceProps> = ({
  card,
  selected = false,
  affordable = true,
  compact = false,
  onPointerDown,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [card.artPath]);

  return (
    <button
      type="button"
      className={[
        'comic-card',
        selected ? 'selected' : '',
        !affordable && !compact ? 'locked' : '',
        compact ? 'compact' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        background: `linear-gradient(155deg, ${card.gradient[0]} 0%, ${card.gradient[1]} 100%)`,
      }}
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={`${card.name} (${card.cost} elixir)`}
    >
      <div className="card-gloss" />

      {!compact && (
        <div className="elixir-badge" aria-hidden="true">
          <span>{card.cost}</span>
        </div>
      )}

      <div className="card-art">
        {!imgFailed ? (
          <img
            src={card.artPath}
            alt={card.name}
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="card-fallback">
            <ArchetypeVectorIcon style={card.puppetStyle} />
            <span className="card-initials">{card.initials}</span>
          </div>
        )}
      </div>

      {!compact && <div className="card-name">{card.name}</div>}
    </button>
  );
};
