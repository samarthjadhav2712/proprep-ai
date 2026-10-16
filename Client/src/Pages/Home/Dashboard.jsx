import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import DashboardLayout from '../../components/Layouts/DashboardLayout'
import axiosInstance from '../../utils/axiosInstance'
import { API_PATHS } from '../../utils/apiPath'
import SummaryCard from '../../components/Cards/SummaryCard'
import MockTestSummaryCard from '../../components/Cards/MockTestSummaryCard'
import MockInterviewSummaryCard from '../../components/Cards/MockInterviewSummaryCard'
import ConfirmationModal from '../../components/Cards/ConfirmationModal'
import CreateSessionForm from './CreateSessionForm'
import CreateMockTestForm from './CreateMockTestForm'
import CreateMockInterviewForm from './CreateMockInterviewForm'
import Modal from '../../components/Modal'
import { CARD_BG } from '../../utils/data'

// --- Elegant Plus Icon ---
const PlusIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="text-white"
  >
    <line x1="12" y1="5" x2="12" y2="19"></line>
    <line x1="5" y1="12" x2="19" y2="12"></line>
  </svg>
)

// --- Core Dashboard Component ---
const Dashboard = () => {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState([])
  const [mockTests, setMockTests] = useState([])
  const [mockInterviews, setMockInterviews] = useState([])
  const [openCreateModal, setOpenCreateModal] = useState(false)
  const [openCreateMockTestModal, setOpenCreateMockTestModal] = useState(false)
  const [openCreateMockInterviewModal, setOpenCreateMockInterviewModal] = useState(false)
  const [openDeleteAlert, setOpenDeleteAlert] = useState({ open: false, data: null, type: 'session' })

  const fetchAllSessions = async () => {
    try {
      const response = await axiosInstance.get(API_PATHS.SESSION.GET_ALL)
      setSessions(response.data?.sessions || [])
    } catch (err) {
      console.error('Error fetching sessions', err)
      setSessions([])
    }
  }

  const fetchAllMockTests = async () => {
    try {
      const response = await axiosInstance.get(API_PATHS.MOCK_TEST.GET_ALL)
      setMockTests(response.data?.tests || [])
    } catch (err) {
      console.error('Error fetching mock tests', err)
      setMockTests([])
    }
  }

  const fetchAllMockInterviews = async () => {
    try {
      const response = await axiosInstance.get(API_PATHS.MOCK_INTERVIEW.GET_ALL)
      setMockInterviews(response.data?.interviews || [])
    } catch (err) {
      console.error('Error fetching mock interviews', err)
      setMockInterviews([])
    }
  }

  // --- In Dashboard.jsx ---

const deleteSession = async () => {
    const sessionToDelete = openDeleteAlert.data;
    if (!sessionToDelete) return;

    // Keep a backup of the current sessions in case the API call fails
    const originalSessions = [...sessions];

    // 1. OPTIMISTIC UPDATE: Remove the session from the UI immediately
    setSessions(currentSessions =>
        currentSessions.filter(session => session._id !== sessionToDelete._id)
    );

    // 2. Close the confirmation modal right away
    setOpenDeleteAlert({ open: false, data: null });

    // 3. Make the API call in the background
    try {
        await axiosInstance.delete(`${API_PATHS.SESSION.DELETE}/${sessionToDelete._id}`);
        // If successful, we don't need to do anything else. The UI is already updated!
        
    } catch (err) {
        console.error("Error deleting session:", err);
        
        // 4. ON FAILURE: Revert the UI to its original state
        setSessions(originalSessions);
        
        // Optional but recommended: Show an error message to the user
        alert(`Failed to delete the "${sessionToDelete.role}" session. Please try again.`);
    }
};

const deleteMockTest = async () => {
  const testToDelete = openDeleteAlert.data;
  if (!testToDelete) return;

  const originalTests = [...mockTests];

  setMockTests((currentTests) =>
    currentTests.filter((test) => test._id !== testToDelete._id)
  );

  setOpenDeleteAlert({ open: false, data: null, type: 'mock-test' });

  try {
    await axiosInstance.delete(`${API_PATHS.MOCK_TEST.DELETE}/${testToDelete._id}`);
  } catch (err) {
    console.error('Error deleting mock test:', err);
    setMockTests(originalTests);
    alert(`Failed to delete the "${testToDelete.role}" mock test. Please try again.`);
  }
};

const deleteMockInterview = async () => {
  const interviewToDelete = openDeleteAlert.data;
  if (!interviewToDelete) return;

  const originalInterviews = [...mockInterviews];

  setMockInterviews((currentInterviews) =>
    currentInterviews.filter((interview) => interview._id !== interviewToDelete._id)
  );

  setOpenDeleteAlert({ open: false, data: null, type: 'mock-interview' });

  try {
    await axiosInstance.delete(`${API_PATHS.MOCK_INTERVIEW.DELETE}/${interviewToDelete._id}`);
  } catch (err) {
    console.error('Error deleting mock interview:', err);
    setMockInterviews(originalInterviews);
    alert(`Failed to delete the "${interviewToDelete.role}" AI mock interview. Please try again.`);
  }
};

  useEffect(() => {
    fetchAllSessions()
    fetchAllMockTests()
    fetchAllMockInterviews()
  }, [])

  const formatDate = (dateString) => {
    if (!dateString) return ''
    return new Date(dateString).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  }

  return (
    <DashboardLayout>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="relative min-h-screen px-6 md:px-10 py-10 bg-gradient-to-br from-white via-gray-50 to-gray-100"
      >
        {/* Header Gradient Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[60vw] h-[30vh] bg-gradient-to-r from-indigo-200/40 to-cyan-200/40 blur-[100px] rounded-full -z-10"></div>

        {/* Page Header */}
        <div className="flex flex-col md:flex-row items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold text-slate-800 tracking-tight">
              Your <span className="text-cyan-600">Interview Prep Sessions</span>
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Manage, review, and expand your personalized AI interview experiences.
            </p>
          </div>
        </div>

        {/* Sessions Grid */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h2 className="text-xl font-semibold text-slate-700"> Sessions</h2>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.97 }}
            className="w-fit flex items-center gap-3 bg-gradient-to-r from-indigo-500 to-cyan-500 text-white font-medium px-5 py-2.5 rounded-full shadow-lg hover:shadow-xl transition-all"
            onClick={() => setOpenCreateModal(true)}
          >
            <PlusIcon />
            Add New Session
          </motion.button>
        </div>
        <AnimatePresence>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {sessions?.length > 0 ? (
              sessions.map((data, index) => (
                <motion.div
                  key={data._id}
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, delay: index * 0.05 }}
                >
                  <SummaryCard
                    colors={CARD_BG[index % CARD_BG.length]}
                    role={data?.role || ''}
                    topicsToFocus={data?.topicsToFocus || ''}
                    experience={data?.experience || '-'}
                    questions={data?.questions?.length || ''}
                    description={data?.description || ''}
                    lastUpdated={formatDate(data?.updatedAt)}
                    onSelect={() => navigate(`/interview-prep/${data?._id}`)}
                    onDelete={() => setOpenDeleteAlert({ open: true, data, type: 'session' })}
                  />
                </motion.div>
              ))
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="col-span-full text-center text-gray-500 py-10"
              >
                No sessions found. Start by creating a new one!
              </motion.div>
            )}
          </div>
        </AnimatePresence>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-10 mb-4">
          <h2 className="text-xl font-semibold text-slate-700">Mock Tests</h2>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.97 }}
            className="w-fit flex items-center gap-3 bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-medium px-5 py-2.5 rounded-full shadow-lg hover:shadow-xl transition-all"
            onClick={() => setOpenCreateMockTestModal(true)}
          >
            <PlusIcon />
            Create Mock Test
          </motion.button>
        </div>
        <AnimatePresence>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {mockTests?.length > 0 ? (
              mockTests.map((data, index) => (
                <motion.div
                  key={data._id}
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, delay: index * 0.05 }}
                >
                  <MockTestSummaryCard
                    colors={CARD_BG[index % CARD_BG.length]}
                    role={data?.role || ''}
                    topicsToFocus={data?.topicsToFocus || ''}
                    experience={Number(data?.experience) || data?.experience || '-'}
                    questionCount={data?.questions?.length || 0}
                    note={data?.note || ''}
                    lastUpdated={formatDate(data?.updatedAt)}
                    onSelect={() => navigate(`/mock-test/${data?._id}`)}
                    onDelete={() => setOpenDeleteAlert({ open: true, data, type: 'mock-test' })}
                  />
                </motion.div>
              ))
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="col-span-full text-center text-gray-500 py-10"
              >
                No mock tests found. Create one and start practicing MCQs!
              </motion.div>
            )}
          </div>
        </AnimatePresence>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-10 mb-4">
          <h2 className="text-xl font-semibold text-slate-700">AI Mock Interview</h2>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.97 }}
            className="w-fit flex items-center gap-3 bg-gradient-to-r from-orange-500 to-amber-500 text-white font-medium px-5 py-2.5 rounded-full shadow-lg hover:shadow-xl transition-all"
            onClick={() => setOpenCreateMockInterviewModal(true)}
          >
            <PlusIcon />
            AI Mock Interview
          </motion.button>
        </div>
        <AnimatePresence>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {mockInterviews?.length > 0 ? (
              mockInterviews.map((data, index) => (
                <motion.div
                  key={data._id}
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, delay: index * 0.05 }}
                >
                  <MockInterviewSummaryCard
                    colors={CARD_BG[index % CARD_BG.length]}
                    role={data?.role || ''}
                    topicsToFocus={data?.topicsToFocus || ''}
                    experience={Number(data?.experience) || data?.experience || '-'}
                    questionCount={data?.questions?.length || 0}
                    note={data?.note || ''}
                    status={data?.status || 'in-progress'}
                    lastUpdated={formatDate(data?.updatedAt)}
                    onSelect={() => navigate(`/ai-mock-interview/${data?._id}`)}
                    onDelete={() => setOpenDeleteAlert({ open: true, data, type: 'mock-interview' })}
                  />
                </motion.div>
              ))
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="col-span-full text-center text-gray-500 py-10"
              >
                No AI mock interviews found. Create one for a voice-based interview simulation.
              </motion.div>
            )}
          </div>
        </AnimatePresence>

        {/* Delete Confirmation */}
        <ConfirmationModal
          isOpen={openDeleteAlert.open}
          message={`Are you sure you want to delete the "${openDeleteAlert.data?.role}" ${openDeleteAlert.type === 'mock-test' ? 'mock test' : openDeleteAlert.type === 'mock-interview' ? 'AI mock interview' : 'session'}?`}
          onConfirm={openDeleteAlert.type === 'mock-test' ? deleteMockTest : openDeleteAlert.type === 'mock-interview' ? deleteMockInterview : deleteSession}
          onCancel={() => setOpenDeleteAlert({ open: false, data: null, type: 'session' })}
        />

        {/* Create Session Modal */}
        <Modal
          isOpen={openCreateModal}
          onClose={() => setOpenCreateModal(false)}
          hideHeader
        >
          <div className="p-2">
            <CreateSessionForm onClose={() => {
              setOpenCreateModal(false)
              fetchAllSessions()
            }} />
          </div>
        </Modal>

        {/* Create Mock Test Modal */}
        <Modal
          isOpen={openCreateMockTestModal}
          onClose={() => setOpenCreateMockTestModal(false)}
          hideHeader
        >
          <div className="p-2">
            <CreateMockTestForm onClose={() => {
              setOpenCreateMockTestModal(false)
              fetchAllMockTests()
            }} />
          </div>
        </Modal>

        {/* Create AI Mock Interview Modal */}
        <Modal
          isOpen={openCreateMockInterviewModal}
          onClose={() => setOpenCreateMockInterviewModal(false)}
          hideHeader
        >
          <div className="p-2">
            <CreateMockInterviewForm onClose={() => {
              setOpenCreateMockInterviewModal(false)
              fetchAllMockInterviews()
            }} />
          </div>
        </Modal>
      </motion.div>
    </DashboardLayout>
  )
}

export default Dashboard
 