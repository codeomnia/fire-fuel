export default function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <div className="inline-block w-12 h-12 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin mb-4" />
        <p className="text-gray-600 text-lg">Загрузка...</p>
      </div>
    </div>
  )
}
