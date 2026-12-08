import apiClient from "./apiClient";

export const companyApi = {
    /** GET /api/company-interview/companies — get list of companies */
    async getCompanies() {
        const res = await apiClient.get("/api/company-interview/companies");
        const data = res.data;
        const list = Array.isArray(data) ? data : data?.companies || [];
        const stats = data?.stats || {};
        return list.map((company) => {
            const key = String(company?.id || company?.name || "").toLowerCase();
            return {
                ...company,
                questionCount:
                    company?.questionCount ??
                    company?.questions_count ??
                    stats?.[key]?.total ??
                    company?.total ??
                    0,
            };
        });
    },

    /** Fetch company details and questions via available backend endpoints */
    async getCompanyDetails(id) {
        const companyKey = String(id || "").trim();
        const [companies, questionsRes] = await Promise.all([
            this.getCompanies().catch(() => []),
            apiClient.get("/api/company-interview/questions", {
                params: { company: companyKey, limit: 100 },
            }),
        ]);
        const questionsData = questionsRes.data;
        const questions = Array.isArray(questionsData)
            ? questionsData
            : questionsData?.questions || [];
        const matched =
            companies.find(
                (c) =>
                    String(c.id || "").toLowerCase() === companyKey.toLowerCase() ||
                    String(c.name || "").toLowerCase() === companyKey.toLowerCase(),
            ) || { id: companyKey, name: companyKey };
        return {
            company: {
                ...matched,
                questionCount: matched.questionCount || questions.length,
            },
            questions,
        };
    },
    
    /** GET /api/company-interview/questions — get all company questions */
    async getQuestions(params = {}) {
        const res = await apiClient.get("/api/company-interview/questions", { params });
        return res.data;
    }
};
