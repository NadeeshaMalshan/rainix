import React from 'react';

const WeatherMap = ({ coordinates, cityName }) => {
  const lat = coordinates?.latitude ?? 4.6;
  const lon = coordinates?.longitude ?? 80.1;
  const zoom = coordinates ? 7 : 4;
  const pinParam = coordinates
    ? `&pin=${lat};${lon};dot${cityName ? `;${encodeURIComponent(cityName)}` : ''}`
    : '';
  const ventuskyUrl = `https://embed.ventusky.com/?p=${lat};${lon};${zoom}&l=rain-3h${pinParam}`;

  return (
    <div className="w-full max-w-[1600px] w-[95vw] mx-auto mt-6 px-2 md:px-6 mb-12">
      <div className="deep-frosted-pill animate-fade-in-up rounded-3xl p-6 shadow-glass relative flex flex-col overflow-hidden" style={{ animationDelay: '0.7s' }}>
         <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4">
            <div className="flex items-center gap-3">
               <h3 className="text-white font-semibold text-lg md:text-xl tracking-wide">Live Weather Radar</h3>
               <span className="text-xs text-white/50 bg-black/20 px-3 py-1 rounded-full backdrop-blur-md">Ventusky</span>
            </div>
         </div>
         <div className="w-full rounded-2xl overflow-hidden relative shadow-inner">
            <div
              style={{
                display: 'block',
                position: 'relative',
                maxWidth: '177.778vh',
                margin: 'auto',
                padding: 0,
                border: 0,
              }}
            >
              <div
                style={{
                  display: 'block',
                  position: 'relative',
                  width: '100%',
                  height: 0,
                  boxSizing: 'content-box',
                  margin: 0,
                  border: 0,
                  padding: '0 0 56.25%',
                  left: 0,
                  top: 0,
                  right: 0,
                  bottom: 0,
                }}
              >
                <iframe
                  title="Ventusky Weather Radar"
                  src={ventuskyUrl}
                  style={{
                    display: 'block',
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: '100%',
                    height: '100%',
                    margin: 0,
                    padding: 0,
                    border: 0,
                    right: 'auto',
                    bottom: 'auto',
                  }}
                  loading="lazy"
                />
              </div>
            </div>
         </div>
      </div>
    </div>
  );
};

export default WeatherMap;
