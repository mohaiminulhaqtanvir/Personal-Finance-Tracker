# টাকার হিসাব (React + TypeScript + Firebase)

নগদ ও ব্যাংকের টাকা, খরচ এবং দৈনিক/সাপ্তাহিক/মাসিক রিপোর্ট।

## সেটআপ
1. `yarn`
2. Firebase Console এ প্রজেক্ট খুলে Web app যোগ করুন
3. Authentication → Sign-in method → Google চালু করুন
4. Firestore Database তৈরি করুন, Rules ট্যাবে `firestore.rules` এর লেখা বসিয়ে Publish করুন
5. `.env.example` কপি করে `.env` নাম দিন, Firebase কনফিগের মান বসান
6. `yarn dev`

## বিল্ড ও ডিপ্লয় (ঐচ্ছিক)
```
yarn build
npx firebase-tools login
npx firebase-tools init   # Hosting (public: dist) ও Firestore বেছে নিন
npx firebase-tools deploy
```
# Personal-Finance-Tracker
