/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: { extend: {} },
  plugins: [],
  safelist: [
    // pastilles du sélecteur
    "bg-red-500","bg-blue-500","bg-green-500","bg-yellow-500","bg-purple-500","bg-gray-500","bg-orange-500",
    // couleurs pour les cases
    "bg-red-50","border-red-400",
    "bg-blue-50","border-blue-400",
    "bg-green-50","border-green-400",
    "bg-yellow-50","border-yellow-400",
    "bg-purple-50","border-purple-400",
    "bg-gray-50","border-gray-400",
    "bg-orange-50","border-orange-400",
  ],
}