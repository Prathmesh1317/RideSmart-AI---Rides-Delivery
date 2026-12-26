import React, { useState } from 'react';
import { ChartNoAxesCombined, Calendar, Clock, Car, CheckCircle2, XCircle, Wallet, Star, Users, Package } from 'lucide-react';
import { bookingStats, bookingStatusSlices } from './statistics';

const money = n => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const Card = ({ label, value, Icon }) => <div className="overview-kpi"><span className="overview-icon"><Icon size={19} /></span><span>{label}</span><strong>{value}</strong></div>;
function StatusChart({ counts, total, other }) {
  const [mode, setMode] = useState('bar');
  const rows = bookingStatusSlices(counts, other);
  const gradient = total ? 'conic-gradient(' + rows.filter(row => row.count > 0).map(row => row.color + ' ' + row.start + '% ' + row.end + '%').join(', ') + ')' : 'var(--field)';
  return <section className="overview-chart">
    <div className="chart-heading"><h3>Booking status</h3><div className="chart-switch" role="group" aria-label="Booking status chart type">
      <button type="button" aria-pressed={mode === 'bar'} onClick={() => setMode('bar')}>Bar chart</button>
      <button type="button" aria-pressed={mode === 'pie'} onClick={() => setMode('pie')}>Pie chart</button>
    </div></div>
    {!total && <p className="overview-empty">No bookings in this period.</p>}
    {mode === 'pie' ? <div className="booking-pie-layout">
      <div className="booking-pie" role="img" aria-label={total ? 'Pie chart: ' + rows.map(row => row.label + ' ' + row.percent.toFixed(1) + ' percent').join(', ') : 'Pie chart: no bookings'} style={{ background: gradient }} />
      <div className="pie-legend">{rows.map(row => <div key={row.key}><i style={{ background: row.color }} /><span>{row.label}</span><strong>{row.count} · {row.percent.toFixed(1)}%</strong></div>)}</div>
    </div> : <div className="status-bars">{rows.map(row => <div key={row.key} className="status-bar-row">
      <span><i style={{ background: row.color }} />{row.label}</span><div className="bar-track" role="img" aria-label={row.label + ': ' + row.count + ' bookings'}><div style={{ width: row.percent + '%', background: row.color }} /></div><strong>{row.count}</strong>
    </div>)}</div>}
  </section>;
}
function TrendChart({ buckets, period }) {
  const max = Math.max(1, ...buckets.map(b => b.count));
  return <section className="overview-chart"><h3>Booking activity</h3><p>{period === 'week' ? 'Monday to Sunday' : period === 'month' ? 'Bookings grouped by dates' : 'Last six calendar months'}</p>
    <div className="trend-chart">{buckets.map(b => <div className="trend-column" key={b.label}>
      <strong>{b.count}</strong><div className="trend-track"><div style={{ height: (b.count / max * 100) + '%' }} role="img" aria-label={b.label + ': ' + b.count + ' bookings'} /></div><span>{b.label}</span>
    </div>)}</div>
  </section>;
}
export default function DashboardOverview({ rides, user, users = [], expanded = false, onToggle }) {
  const [period, setPeriod] = useState('all'), [kind, setKind] = useState('all');
  const stats = bookingStats(rides, user, period, kind);
  const c = stats.counts, driver = user.role === 'driver', admin = user.role === 'admin';
  const cards = [
    [driver ? 'Assigned bookings' : 'Total bookings', stats.total, Calendar],
    [driver ? 'Awaiting pickup' : 'Pending', driver ? c.accepted : c.requested, Clock],
    [driver ? 'In progress' : 'Active trips', driver ? c.in_progress : c.accepted + c.in_progress, Car],
    ['Completed', c.completed, CheckCircle2], ['Cancelled', c.cancelled, XCircle],
    [driver ? 'Recorded paid fare' : admin ? 'Recorded paid fares' : 'Completed paid fare', money(stats.paidFare), Wallet]
  ];
  const available = rides.filter(r => r.status === 'requested' && (kind === 'all' || r.kind === kind));
  return <section className="panel overview-panel" aria-label="Statistical overview">
    <div className="section-heading overview-heading"><div className="section-title"><span className="section-icon"><ChartNoAxesCombined size={21} /></span><div><h2>{driver ? 'Driver performance' : admin ? 'Platform analytics' : 'Your travel overview'}</h2><p>Statistical overview</p></div></div>
      <button type="button" className="teal-button stats-toggle" aria-expanded={expanded} aria-controls="statistics-content" onClick={onToggle}>{expanded ? 'Hide statistics' : 'Show statistics'}</button>
    </div>
    <div id="statistics-content" hidden={!expanded}>
      <div className="overview-filters"><label>Period<select value={period} onChange={e => setPeriod(e.target.value)}><option value="all">All time</option><option value="week">This week</option><option value="month">This month</option></select></label>
        <label>Service<select value={kind} onChange={e => setKind(e.target.value)}><option value="all">All bookings</option><option value="taxi">Rides</option><option value="parcel">Deliveries</option></select></label></div>
      <div className="overview-kpis">{cards.map(([label, value, Icon]) => <Card key={label} label={label} value={value} Icon={Icon} />)}</div>
      <div className="overview-service"><span><Car size={16} /> Taxi rides <strong>{stats.rides}</strong></span><span><Package size={16} /> Parcel deliveries <strong>{stats.parcels}</strong></span>
        {driver && <span><Star size={16} /> Average rating <strong>{stats.ratings === null ? 'Not rated' : stats.ratings.toFixed(1) + ' / 5'}</strong></span>}</div>
      <div className="overview-graphs"><StatusChart counts={c} total={stats.total} other={stats.other} /><TrendChart buckets={stats.buckets} period={period} /></div>
      {driver && <div className="overview-current"><h3>Current requests</h3><div className="overview-service"><span>Open requests <strong>{available.length}</strong></span><span>Your offers on open requests <strong>{available.filter(r => r.offers?.some(o => o.driver === user.id)).length}</strong></span></div><p>Current network requests are separate from assigned bookings and the date filter.</p></div>}
      {admin && <div className="overview-current"><h3>Current network</h3><div className="overview-network"><Card label="Customer accounts" value={users.filter(u => u.role === 'rider').length} Icon={Users} /><Card label="Approved drivers" value={users.filter(u => u.role === 'driver' && u.approved).length} Icon={Car} /><Card label="Drivers marked online" value={users.filter(u => u.role === 'driver' && u.approved && u.online).length} Icon={CheckCircle2} /><Card label="Pending approvals" value={users.filter(u => !u.approved).length} Icon={Clock} /></div><p>Account and availability counts are current, not filtered by booking date.</p></div>}
      <p className="route-note">Filters use booking creation dates in your device time zone. Paid fares are recorded completed booking values (cash and Razorpay TEST payments), not profit or driver payouts.{stats.undated > 0 ? ' ' + stats.undated + ' older record(s) without a date appear only in All time.' : ''}</p>
    </div>
  </section>;
}
