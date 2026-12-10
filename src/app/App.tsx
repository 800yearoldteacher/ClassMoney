// 화면 주소(해시 라우팅): #/teacher, #/board, #/student
import { HashRouter, Route, Routes } from 'react-router-dom';
import { BoardPage } from '../pages/board/BoardPage';
import { HomePage } from '../pages/HomePage';
import { StudentPage } from '../pages/student/StudentPage';
import { TeacherPage } from '../pages/teacher/TeacherPage';
import { ToastProvider } from '../ui/components';
import { LastScreen } from './LastScreen';
import { SessionProvider } from './session';

export function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <HashRouter>
          <LastScreen />
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/teacher/*" element={<TeacherPage />} />
            <Route path="/board/*" element={<BoardPage />} />
            <Route path="/student/*" element={<StudentPage />} />
            <Route path="*" element={<HomePage />} />
          </Routes>
        </HashRouter>
      </ToastProvider>
    </SessionProvider>
  );
}
