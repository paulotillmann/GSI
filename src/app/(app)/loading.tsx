export default function AuthenticatedAppLoading() {
  return (
    <div style={{ paddingTop: 18 }} aria-busy="true" aria-live="polite">
      <div className="phead">
        <div className="phead__text">
          <div
            className="skeleton"
            style={{ width: 140, height: 24, marginBottom: 10 }}
          />
          <div
            className="skeleton"
            style={{ width: 280, height: 34, marginBottom: 10 }}
          />
          <div className="skeleton" style={{ width: "60%", height: 18 }} />
        </div>
      </div>

      <section className="kpis" aria-label="Carregando conteúdo">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className={`kpi kpi--${item}`}>
            <div className="skeleton" style={{ width: "55%", height: 16 }} />
            <div
              className="skeleton"
              style={{ width: "70%", height: 28, marginTop: 14 }}
            />
            <div
              className="skeleton"
              style={{ width: "85%", height: 14, marginTop: "auto" }}
            />
          </div>
        ))}
      </section>

      <section className="ov-row ov-row--a">
        <div className="card">
          <div
            className="skeleton"
            style={{ width: 200, height: 20, marginBottom: 14 }}
          />
          <div className="skeleton" style={{ width: "100%", height: 220 }} />
        </div>
        <div className="card">
          <div
            className="skeleton"
            style={{ width: 180, height: 20, marginBottom: 14 }}
          />
          <div className="skeleton" style={{ width: "100%", height: 220 }} />
        </div>
      </section>
    </div>
  );
}

