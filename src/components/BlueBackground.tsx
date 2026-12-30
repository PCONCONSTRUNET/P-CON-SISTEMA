interface BlueBackgroundProps {
  /** Sem movimento: usado no painel, onde há muitos cards e listas sobre o fundo. */
  still?: boolean;
}

const BlueBackground = ({ still = false }: BlueBackgroundProps) => (
  <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none bg-[#04172f]" aria-hidden="true">
    <div
      className="absolute inset-0"
      style={{ background: 'linear-gradient(150deg, #04264f 0%, #063a70 45%, #071c3d 100%)' }}
    />
    <div
      className={`absolute -right-[20%] -top-[35%] h-[90vmax] w-[90vmax] rounded-full ${still ? '' : 'bg-drift'}`}
      style={{ background: 'radial-gradient(circle, hsl(210 95% 48% / 0.26), transparent 62%)' }}
    />
    <div
      className={`absolute -bottom-[45%] -left-[25%] h-[85vmax] w-[85vmax] rounded-full ${still ? '' : 'bg-drift'}`}
      style={{
        background: 'radial-gradient(circle, hsl(226 80% 50% / 0.24), transparent 62%)',
        animationDirection: 'alternate-reverse',
      }}
    />
    {/* Malha de pontos que some em direção às bordas */}
    <div
      className="absolute inset-0"
      style={{
        backgroundImage: 'radial-gradient(hsl(210 100% 85% / 0.13) 1px, transparent 1.4px)',
        backgroundSize: '26px 26px',
        maskImage: 'radial-gradient(ellipse 75% 65% at 65% 15%, #000, transparent)',
        WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 65% 15%, #000, transparent)',
      }}
    />
    <div
      className="absolute inset-0"
      style={{ background: 'linear-gradient(180deg, transparent 55%, hsl(215 80% 6% / 0.5))' }}
    />
  </div>
);

export default BlueBackground;
