import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Approvals from "./pages/Approvals";
import AuditLogs from "./pages/AuditLogs";
import DeploymentHistory from "./pages/DeploymentHistory";
import IncidentDetail from "./pages/IncidentDetail";
import Incidents from "./pages/Incidents";
import InvestigationDetail, { Investigations } from "./pages/Investigations";
import Overview from "./pages/Overview";
import PublicIncidents from "./pages/PublicIncidents";
import Settings from "./pages/Settings";
import SystemHealth from "./pages/SystemHealth";
import Websites, { WebsiteDetailPage } from "./pages/Websites";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="websites" element={<Websites />} />
        <Route path="websites/:name" element={<WebsiteDetailPage />} />
        <Route path="incidents" element={<Incidents />} />
        <Route path="incidents/:id" element={<IncidentDetail />} />
        <Route path="investigations" element={<Investigations />} />
        <Route path="investigations/:id" element={<InvestigationDetail />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="system-health" element={<SystemHealth />} />
        <Route path="service-health" element={<Navigate to="/system-health" replace />} />
        <Route path="settings" element={<Settings />} />
        <Route path="deployments" element={<DeploymentHistory />} />
        <Route path="audit" element={<AuditLogs />} />
        <Route path="public-incidents" element={<PublicIncidents />} />
        <Route path="*" element={<div className="py-16 text-center text-slate-500">Page not found</div>} />
      </Route>
    </Routes>
  );
}
