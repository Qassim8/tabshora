/**
 * Very common passwords that are long enough to pass the length rule
 * (10 characters or more). Compared after lowercasing and dropping
 * everything but letters and digits. A deliberately small list: the
 * 10,000-entry file of docs/server/03-auth-security.md §3 is not bundled
 * (see report-B1: the shorter ones are already refused by length).
 */
const COMMON = [
  "1234567890", "12345678901", "123456789012", "0123456789", "0987654321",
  "1234567891", "1q2w3e4r5t", "1qaz2wsx3edc", "qwertyuiop", "qwertyuiop1",
  "qwerty1234", "qwerty12345", "qwerty123456", "asdfghjkl", "asdfghjkl1",
  "asdfghjkl123", "zxcvbnm123", "zxcvbnmasd", "password123", "password1234",
  "password12345", "password123456", "passw0rd123", "passw0rd1234", "p@ssw0rd123",
  "p@ssword123", "password01", "password11", "password12", "password1!",
  "password2024", "password2025", "password2026", "iloveyou12", "iloveyou123",
  "iloveyou1234", "welcome123", "welcome1234", "welcome12345", "letmein123",
  "letmein1234", "admin12345", "admin123456", "administrator", "administrator1",
  "changeme123", "changeme1234", "changemenow", "abcdefghij", "abcdefghijk",
  "abcd123456", "abcd1234567", "abc1234567", "abc123456789", "monkey1234",
  "dragon1234", "football123", "football1234", "baseball123", "superman123",
  "princess123", "sunshine123", "trustno1234", "mypassword1", "mypassword12",
  "mypassword123", "myp@ssword1", "tabshora123", "tabshora1234", "tabshora12345",
  "tabshora2026", "tabshora2025", "school12345", "school123456", "schooladmin",
  "schooladmin1", "teacher1234", "teacher12345", "student1234", "student12345",
  "11111111111", "111111111111", "00000000000", "000000000000", "1111111111",
  "0000000000", "2222222222", "9999999999", "1234512345", "1212121212",
  "123123123123", "1231231231", "12341234123", "123456789a", "123456789abc",
  "a123456789", "a1234567890", "aa123456789", "qazwsxedc123", "qazwsxedcrfv",
  "q1w2e3r4t5", "q1w2e3r4t5y6", "1q2w3e4r5t6y", "zaq12wsxcde3", "999999999999",
  "kingofkings", "lovelove12", "babygirl123", "ashley12345", "michael1234",
  "jennifer123", "jordan23456", "charlie1234", "liverpool12", "chelsea1234",
  "arsenal1234", "barcelona12", "realmadrid1", "realmadrid", "manchester1",
  "samsung1234", "iphone12345", "computer123", "internet123", "starwars123",
  "whatever123", "freedom1234", "shadow12345", "master12345", "hello12345",
  "hello123456", "test123456", "test1234567", "testing1234", "default1234",
  "guest123456", "root1234567", "secret12345", "secret123456", "qwertyui12",
].map((p) => p.replace(/[^a-z0-9]/g, ""));

const SET = new Set(COMMON);

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export const isCommonPassword = (password: string): boolean =>
  SET.has(squash(password));
