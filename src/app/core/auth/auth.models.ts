import { User } from '../models/user.models';

export interface AuthSession {
  user: User;
  accessToken: string;
  refreshToken: string;
}
