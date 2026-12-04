export const API_PATHS = {
    AUTH:{
        REGISTER : "/api/auth/register",
        LOGIN:"/api/auth/login",
        GET_PROFILE:"/api/auth/profile",
    },

    IMAGE:{
        UPLOAD_IMAGE: "/api/auth/upload-image",
    },

    AI:{
        GENERATE_QUESTION : "/api/ai/generate-questions",
        GENERATE_EXPLANATION : "/api/ai/generate-explanation",
        GENERATE_MOCK_TEST: "/api/ai/generate-mock-test",
        GENERATE_MOCK_INTERVIEW_QUESTIONS: "/api/ai/generate-mock-interview-questions",
        GENERATE_MOCK_INTERVIEW_FEEDBACK: "/api/ai/generate-mock-interview-feedback",
        GENERATE_STUDY_MATERIAL: "/api/ai/generate-study-material",
    },

    SESSION:{
        CREATE : "/api/sessions/create",
        GET_ALL:"/api/sessions/my-sessions",
        GET_ONE:(id)=>`/api/sessions/${id}`,
        DELETE: '/api/sessions',
    },

    QUESTION:{
        ADD_TO_SESSION : "/api/questions/add",
        PIN:(id)=>`/api/questions/${id}/pin`,
        UPDATE_NOTE : (id)=>`/api/questions/${id}/note`,
    },

    MOCK_TEST: {
        CREATE: "/api/mock-tests/create",
        GET_ALL: "/api/mock-tests/my-tests",
        GET_ONE: (id) => `/api/mock-tests/${id}`,
        DELETE: "/api/mock-tests",
    },

    MOCK_INTERVIEW: {
        CREATE: "/api/mock-interviews/create",
        GET_ALL: "/api/mock-interviews/my-interviews",
        GET_ONE: (id) => `/api/mock-interviews/${id}`,
        DELETE: "/api/mock-interviews",
    },

    SARVAM: {
        TTS: "/api/sarvam/tts",
        STT: "/api/sarvam/stt",
    }
};