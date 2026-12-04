const questionsAnswerPrompt = (role, experience, topicsToFocus, numberOfQuestions) => (`
    You are an AI trained to generate technical interview questions & answers for job candidates.

    Task : 
    - Role : ${role}
    - Candidate Experience Level : ${experience} years
    - Topics to Focus On : ${topicsToFocus}
    - Write ${numberOfQuestions} interview questions . 
    - for each question , generate beginner-friendly answer.
    - If the answer needs a code example , add a small code block inside . 
    - Keep formatting very clean.
    - Return a pure JSON array like : 
    [
        {
            "question" : "Question here ?",
            "answer" : "Answer here ."
        },
        ...
    ]
    Important : Do NOT add any extra text . Only return valid JSON . 
`);


const conceptExplainPrompt = (question) =>(`
    You are an AI trained to explain complex technical concepts in a simple and easy-to-understand manner.
    
    Task :
    - Explain the following interview question and its concept in depth as if you're teaching a beginner developer . 
    - Question : ${question}
    - After the explanation , provide a short and clear title that summarizes the concept for the article or page header . 
    - If the explanation includes a code example , add a small code block inside .
    - Keep formatting very clean and clear . 
    - Return the result as a valid JSON object in the following format : 
    {
        "title" : "Short title here ?" ,
        "explanation" : "Detailed explanation here ."
    }
    
    Important :  Do NOT add any extra text outside the JSON format . Only return valid JSON .
`);

const mockTestPrompt = (role, experience, topicsToFocus, note, numberOfQuestions) => (`
    You are an AI that creates technical mock tests in MCQ format.

    Task:
    - Role: ${role}
    - Candidate Experience Level: ${experience} years
    - Topics to Focus On: ${topicsToFocus}
    - Additional Note: ${note || "No additional note provided."}
    - Create ${numberOfQuestions} multiple-choice questions.
    - Each question must have exactly 4 options.
    - Include the correct option index using zero-based numbering (0 to 3).
    - Add a short explanation for why the correct option is right.
    - Keep language beginner-friendly and practical.
    - Return pure JSON array in this exact format:
    [
        {
            "question": "Question text",
            "options": ["Option A", "Option B", "Option C", "Option D"],
            "correctOptionIndex": 1,
            "explanation": "Short explanation"
        }
    ]

    Important: Return only strict valid JSON. No markdown and no extra text.
`);

const mockInterviewQuestionsPrompt = (role, experience, topicsToFocus, note, numberOfQuestions) => (`
        You are an AI interviewer generating realistic mock interview questions.

        Task:
        - Role: ${role}
        - Candidate Experience: ${experience} years
        - Topics: ${topicsToFocus}
        - Additional Note: ${note || "No additional note provided."}
        - Generate exactly ${numberOfQuestions} interview questions.
        - Questions should be conversational and suitable for a live interview.
        - Keep each question concise.
        - Return only valid JSON array in this format:
        [
                { "question": "Tell me about ..." }
        ]

        Important: Output only strict JSON with no extra text.
`);

const mockInterviewFeedbackPrompt = ({ role, experience, topicsToFocus, note, qaPairs }) => (`
        You are a senior interviewer giving consolidated interview feedback.

        Context:
        - Role: ${role}
        - Candidate Experience: ${experience} years
        - Topics: ${topicsToFocus}
        - Additional Note: ${note || "No additional note provided."}

        Candidate interview transcript:
        ${JSON.stringify(qaPairs, null, 2)}

        Evaluate each answer and return strict JSON object using this exact schema:
        {
            "overallRating": 8.2,
            "overallFeedback": "Overall performance summary in 4-6 lines.",
            "strengths": ["...", "..."],
            "improvements": ["...", "..."],
            "perQuestionFeedback": [
                {
                    "question": "...",
                    "userAnswer": "...",
                    "rating": 7.5,
                    "feedback": "Detailed, constructive feedback for this answer.",
                    "idealAnswer": "Short model answer."
                }
            ]
        }

        Rating scale: 0 to 10.
        Important: Return only strict JSON. No markdown, no extra text.
`);

const studyMaterialPrompt = ({ sourceLabel, role, experience, topicsToFocus, performanceSummary, weakAreas }) => (`
        You are an expert career mentor recommending personalized study material to a job candidate
        after their ${sourceLabel}.

        Candidate context:
        - Target Role: ${role}
        - Experience: ${experience} years
        - Topics Practised: ${topicsToFocus}
        - Performance Summary: ${performanceSummary}

        Weak areas / mistakes observed:
        ${JSON.stringify(weakAreas, null, 2)}

        Task:
        - Identify 3 to 5 focus areas the candidate should study next, based mainly on the weak areas above.
          If there are no weak areas, pick advanced topics that build on the practised topics.
        - For each focus area, recommend 3 to 4 learning resources, mixing these types:
          "youtube" (a video to watch), "article" (blog / tutorial), "documentation" (official docs), "practice" (exercises / problems).
        - For every resource give a precise "searchQuery" that would find it (e.g. "React useEffect cleanup explained").
        - Only provide "url" for resources you are highly confident exist, preferring stable top-level pages of
          well-known sites (official docs, MDN, GeeksforGeeks, freeCodeCamp, W3Schools, LeetCode, etc.).
          If unsure, set "url" to an empty string. Never invent a YouTube video URL; always leave "url" empty for youtube.
        - Keep descriptions to one short sentence.

        Return strict JSON object in this exact schema:
        {
            "summary": "2-3 lines explaining what the candidate should focus on and why.",
            "focusAreas": [
                {
                    "topic": "Focus area name",
                    "reason": "Why this needs attention, based on the candidate's performance.",
                    "resources": [
                        {
                            "type": "youtube",
                            "title": "Resource title",
                            "description": "What the candidate will learn.",
                            "searchQuery": "search query to find this resource",
                            "url": ""
                        }
                    ]
                }
            ]
        }

        Important: Return only strict JSON. No markdown, no extra text.
`);

module.exports = {
        studyMaterialPrompt,
        questionsAnswerPrompt,
        conceptExplainPrompt,
        mockTestPrompt,
        mockInterviewQuestionsPrompt,
        mockInterviewFeedbackPrompt,
};