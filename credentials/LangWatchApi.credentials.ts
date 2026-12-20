import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class LangWatchApi implements ICredentialType {
	name = 'langwatchApi';
	displayName = 'LangWatch API';

	icon: Icon = 'file:langwatch.svg';

	documentationUrl = 'https://docs.langwatch.ai/';

	properties: INodeProperties[] = [
		{
			displayName: 'LangWatch Endpoint',
			name: 'host',
			type: 'string',
			default: 'https://app.langwatch.ai',
			description: 'The base URL for your LangWatch instance, defaults to the cloud instance',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Your LangWatch API key',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				// X-Auth-Token is the legacy header, still required on some endpoints
				'X-Auth-Token': '={{ $credentials.apiKey }}',
				Authorization: '=Bearer {{ $credentials.apiKey }}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{ $credentials.host }}',
			url: '/api/prompts',
			method: 'GET',
		},
	};
}
