import { ApiResponse } from '@toke/shared';

import axiosClient, { apiRequest, memoRequestScope } from '@/tools/Fetch.Client';

const baseUrl = '/memo';

export interface UploadFileResponse {
    success: boolean;
    url: string;
    type: 'image' | 'audio' | 'file';
    filename: string;
}

export interface CreateMemo {
    user_author: string;
    target_user: string;
    type: string;
    title: string;
    message: MessageContent[];
}

export interface MessageContent {
    type: 'text' | 'link';
    content: string;
}

export interface SendReplyPayload {
    user: string;
    message: MessageContent[];
}

export interface ValidateMemoPayload {
    memo_guid: string;
    action: 'approve' | 'reject';
    message?: MessageContent[];
}

export interface UploadedAttachment {
    originalName: string;
    mimeType: string;
    size: number;
    url: string;
}

export interface UploadMultipleResponse {
    success: boolean;
    attachments: UploadedAttachment[];
}

export interface MemoRealtimeTicket {
    realtime_ticket: string;
    expires_at: string;
}
export interface MemoCapabilities {
    comment?: boolean;
    edit?: boolean;
    submit?: boolean;
    validate?: boolean;
    reject?: boolean;
    revoke?: boolean;
}
export interface MemoAttachment {
    id: string;
    name: string;
    mime: string;
}
export type MemoCommand =
    | { action: 'CREATE'; targetGuid: string; type: string; title: string; text: string }
    | ({ guid: string; version: string | null } & (
        { action: 'EDIT'; title: string; text: string; retain?: string[] } |
        { action: 'REPLY'; text: string } |
        { action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'REVOKE' }
    ));

export interface MemoRecipient {
    guid: string;
    first_name?: string;
    last_name?: string;
}

const MAX_FILES = 8;

export default class MemoService {
    static async recipients(): Promise<MemoRecipient[]> {
        const response = await apiRequest<ApiResponse<{ recipients: MemoRecipient[] }>>({
            path: `${baseUrl}/recipients`, method: 'GET',
        });
        if (!response.success || !Array.isArray(response.data?.recipients))
            throw new Error('Réponse inattendue lors du chargement des destinataires.');
        return response.data.recipients;
    }

    static async command(command: MemoCommand, commandId: string, upload?: {
        files: File[]; signal?: AbortSignal; progress?: (percent: number) => void;
    }): Promise<{ guid: string; version: string }> {
        const payload = { ...command, commandId };
        let data: FormData | typeof payload = payload;
        if (upload?.files.length) {
            data = new FormData();
            data.append('command', JSON.stringify(payload));
            for (const file of upload.files) data.append('files', file);
        }
        const response = await apiRequest<ApiResponse<{ guid: string; version: string }>>({
            path: `${baseUrl}/commands`, method: 'POST', data, signal: upload?.signal,
            ...(data instanceof FormData ? { headers: { 'Content-Type': false },
                onUploadProgress: event => {
                    if (event.total) upload?.progress?.(Math.min(100, Math.round(event.loaded / event.total * 100)));
                } } : {}),
        });
        if (!response.success || !response.data?.guid || !response.data.version)
            throw new Error('Confirmation du serveur indisponible.');
        return response.data;
    }

    static async media(guid: string, id: string, signal?: AbortSignal): Promise<Blob> {
        return apiRequest<Blob>({ path: `${baseUrl}/${encodeURIComponent(guid)}/media/${encodeURIComponent(id)}`,
            method: 'GET', responseType: 'blob', signal });
    }
    static async loadFiles(url: string): Promise<Blob> {
        const normalizedUrl = url?.trim();
        if (!normalizedUrl) {
            throw new Error('URL du fichier manquante');
        }

        const response = await axiosClient.get(`${baseUrl}/`, {
            ...memoRequestScope(),
            params: { url: normalizedUrl },
            responseType: 'blob',
        });
        return response.data;
    }

    static async uploadFile(file: File): Promise<UploadedAttachment> {
        const formData = new FormData();
        formData.append('files', file);

        const response = await apiRequest<ApiResponse<{ attachments: UploadedAttachment[] }>>({
            path: `${baseUrl}/attachments`,
            method: 'POST',
            data: formData,
            headers: { 'Content-Type': 'multipart/form-data' },
        });

        if (!response.success || !response.data?.attachments?.[0]) {
            throw new Error('Réponse upload invalide');
        }
        return response.data.attachments[0];
    }

    static async uploadMultipleFiles(files: File[]): Promise<UploadedAttachment[]> {
        if (files.length === 0) return [];
        if (files.length > MAX_FILES) throw new Error(`Maximum ${MAX_FILES} fichiers autorisés`);

        const formData = new FormData();
        files.forEach((file) => formData.append('files', file));

        const response = await apiRequest<ApiResponse>({
            path: `${baseUrl}/attachments`,
            method: 'POST',
            data: formData,
            headers: { 'Content-Type': 'multipart/form-data' },
        });

        if (!response.success) {
            throw new Error(
                `Erreur lors de l'upload des fichiers : ${response.data?.error?.message || 'Aucun message d\'erreur'}`,
            );
        }

        return response.data.attachments;
    }

    static buildMessageContent(
        textContent: string,
        uploadedFiles: UploadedAttachment[],
    ): MessageContent[] {
        const messages: MessageContent[] = [];

        if (textContent.trim()) {
            messages.push({ type: 'text', content: textContent.trim() });
        }

        uploadedFiles.forEach((file) => {
            messages.push({ type: 'link', content: file.url });
        });

        return messages;
    }

    /** Manager -> employé via le BFF. */
    static async sendReply(guid: string, payload: SendReplyPayload): Promise<any> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/reply/${guid}`,
            method: 'PATCH',
            data: payload,
        });
    }

    /** Création depuis l'interface manager via le BFF. */
    static async createMemo(memo: CreateMemo): Promise<any> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/memo`,
            method: 'POST',
            data: {
                author_user: memo.user_author,
                target_user: memo.target_user,
                memo_type: memo.type,
                title: memo.title,
                memo_content: [
                    {
                        user: memo.user_author,
                        message: memo.message,
                    },
                ],
            },
        });
    }

    static async validateMemo(guid: string, user: string): Promise<ApiResponse> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/validate/${guid}`,
            method: 'PATCH',
            data: { validator_user: user },
        });
    }

    static async rejetMemo(guid: string, user: string): Promise<ApiResponse> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/rejet/${guid}`,
            method: 'PATCH',
            data: { validator_user: user },
        });
    }

    static async revokeMemo(guid: string, user: string): Promise<ApiResponse> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/revoke/${guid}`,
            method: 'PATCH',
            data: { validator_user: user },
        });
    }

    static async uploadAudioBlob(
        audioBlob: Blob,
        filename: string = 'audio.webm',
    ): Promise<UploadedAttachment> {
        const file = new File([audioBlob], filename, { type: audioBlob.type });
        return await MemoService.uploadFile(file);
    }

    static async listMemo(managerGuid: string, params: {
        offset?: number; limit?: number; memo_type?: string; memo_status?: string;
        target_user?: string; search?: string; sort?: 'recent' | 'oldest';
    } = {}): Promise<ApiResponse> {
        const query = new URLSearchParams({ supervisor: managerGuid,
            offset: String(params.offset ?? 0), limit: String(params.limit ?? 25) });
        for (const [key, value] of Object.entries(params)) {
            if (value !== undefined && value !== null && value !== '' && key !== 'offset' && key !== 'limit')
                query.set(key, String(value));
        }
        const response = await apiRequest<ApiResponse>({ path: `${baseUrl}/list?${query}`, method: 'GET' });
        const list = response?.data?.memos ?? (response as any)?.memos;
        if (!response?.success || !Array.isArray(list?.items)) {
            const code = response?.error?.code || 'memo_read_invalid_response';
            throw Object.assign(new Error(code), { code });
        }
        return response;
    }

    static async markAsRead(memoGuid: string, seenAt: string): Promise<ApiResponse<{ readAt: string }>> {
        return await apiRequest<ApiResponse>({
            path: `${baseUrl}/${encodeURIComponent(memoGuid)}/read`,
            method: 'PATCH', data: { seen_at: seenAt },
        });
    }

    static async readState(): Promise<{ revision: string; unreadTotal: number }> {
        const response = await apiRequest<ApiResponse<{ revision: string; unreadTotal: number }>>({
            path: `${baseUrl}/state`, method: 'GET',
        });
        if (!response.success || typeof response.data?.revision !== 'string' ||
            !Number.isSafeInteger(response.data.unreadTotal) || response.data.unreadTotal < 0)
            throw new Error('État de lecture des mémos indisponible.');
        return response.data;
    }

    static async getMemoByGuid(guid: string): Promise<ApiResponse> {
        const response = await apiRequest<ApiResponse>({
            path: `${baseUrl}/${encodeURIComponent(guid)}`,
            method: 'GET',
        });
        const memo = response?.data?.memo ?? (response as any)?.memo;
        if (!response?.success || !memo?.guid) {
            const code = response?.error?.code || 'memo_read_invalid_response';
            throw Object.assign(new Error(code), { code });
        }
        return response;
    }

    /**
     * Ticket BFF court pour ouvrir le namespace /memo-realtime.
     * Identité dérivée exclusivement de la session REST.
     */
    static async createRealtimeTicket(): Promise<MemoRealtimeTicket> {
        const response = await apiRequest<ApiResponse>({
            path: `${baseUrl}/realtime-ticket`,
            method: 'POST',
        });

        if (!response?.success) {
            throw new Error(response?.error?.message || 'Impossible de créer le ticket temps réel');
        }

        const data = response.data?.data ?? response.data;
        return {
            realtime_ticket: data.realtime_ticket,
            expires_at: data.expires_at,
        };
    }
}
