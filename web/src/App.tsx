import { Route, Routes } from "react-router-dom";
import ChildHome from "./child/Home";
import TodayWorkoutPage from "./child/TodayWorkout";
import WorkoutCompletePage from "./child/WorkoutComplete";
import HistoryPage from "./child/History";
import AdminApp from "./admin/AdminApp";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<ChildHome />} />
      <Route path="/workout/:instanceId" element={<TodayWorkoutPage />} />
      <Route path="/workout/:instanceId/complete" element={<WorkoutCompletePage />} />
      <Route path="/history" element={<HistoryPage />} />
      <Route path="/admin/*" element={<AdminApp />} />
    </Routes>
  );
}
