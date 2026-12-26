/** Stands in for `firebase-admin/auth`: a token is `uid` or `uid@age-in-seconds`. */
export function getAuth() {
  return {
    async verifyIdToken(token: string) {
      const [uid, age] = token.split('@');
      if (!uid) throw new Error('bad token');
      return { uid, auth_time: Math.floor(Date.now() / 1000) - Number(age ?? 0) };
    },
  };
}
