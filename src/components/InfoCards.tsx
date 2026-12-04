type InfoCardsProps = {
  title: string;
  items: { label: string; value: string }[];
};

const InfoCards = ({ title, items }: InfoCardsProps) => (
  <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow">
    <h2 className="text-xl font-bold">{title}</h2>
    <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-3xl border border-slate-200 bg-slate-50 p-4"
        >
          <p className="text-sm text-slate-500">{item.label}</p>
          <p className="mt-2 font-semibold text-slate-900">{item.value}</p>
        </div>
      ))}
    </div>
  </section>
);

export default InfoCards;
