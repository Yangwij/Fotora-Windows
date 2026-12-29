// A wall instance owns its camera and entry animation. Only replace its
// photo list when the import publishes a new batch for this exact seed.
window.useWallImport = function useWallImport(React, payload, setPayload) {
  React.useEffect(() => {
    const receive = ({origin, source, data}) => {
      if (source !== parent || origin !== location.origin ||
          data?.type !== "photo-wall:append" || !Array.isArray(data.items)) return;
      setPayload(current => {
        if (!current || current.wallSeed !== data.seed) return current;
        const byId = new Map(current.items.map(item => [item.id, item]));
        for (const photo of data.items) {
          if (photo.kind !== "photo") continue;
          const index = byId.get(photo.id)?.index ?? byId.size;
          byId.set(photo.id, {...photo, index});
        }
        const breaks = current.batchEnds || [current.items.length];
        return {...current, incremental: true, items: [...byId.values()],
          batchEnds: byId.size > current.items.length ? [...breaks, byId.size] : breaks};
      });
    };
    addEventListener("message", receive);
    return () => removeEventListener("message", receive);
  }, [setPayload]);
  React.useLayoutEffect(() => {
    if (payload) document.documentElement.dataset.wallCount = payload.items.length;
  }, [payload]);
};
