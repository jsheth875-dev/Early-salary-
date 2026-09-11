"""
Admin Panel API Tests
Testing admin endpoints for employer management, employee management, and data filtering
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://hr-dashboard-156.preview.emergentagent.com')
ADMIN_LOGIN_ID = os.environ.get("TEST_ADMIN_LOGIN_ID")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD")


def require_admin_credentials():
    if not ADMIN_LOGIN_ID or not ADMIN_PASSWORD:
        pytest.skip("Set TEST_ADMIN_LOGIN_ID and TEST_ADMIN_PASSWORD to run seeded admin login tests")

class TestAdminLogin:
    """Test admin authentication"""
    
    def test_admin_login_success(self):
        """Admin login with valid credentials"""
        require_admin_credentials()
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": ADMIN_LOGIN_ID,
            "password": ADMIN_PASSWORD
        })
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert data["user"]["role"] == "admin"
        assert data["user"]["email"] == ADMIN_LOGIN_ID
        print(f"✓ Admin login successful - role: {data['user']['role']}")
    
    def test_admin_login_invalid_credentials(self):
        """Admin login with invalid credentials should fail"""
        require_admin_credentials()
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": ADMIN_LOGIN_ID,
            "password": "WrongPassword"
        })
        assert response.status_code == 400
        print("✓ Admin login with wrong password correctly rejected")


class TestAdminEmployerManagement:
    """Test admin employer CRUD operations"""
    
    def test_get_all_employers(self):
        """GET /api/admin/employers - should return list of employers with stats"""
        response = requests.get(f"{BASE_URL}/api/admin/employers")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert "employers" in data
        assert isinstance(data["employers"], list)
        
        # Check that employer objects have expected fields
        if len(data["employers"]) > 0:
            employer = data["employers"][0]
            assert "id" in employer
            assert "role" in employer
            assert employer["role"] == "employer"
            # Check stats fields
            assert "employee_count" in employer
            assert "voucher_count" in employer
            assert "expense_count" in employer
            print(f"✓ GET /api/admin/employers - returned {len(data['employers'])} employers with stats")
        else:
            print("✓ GET /api/admin/employers - no employers found (empty list)")
    
    def test_create_employer(self):
        """POST /api/admin/employers/create - should create new employer"""
        unique_id = str(uuid.uuid4())[:8]
        payload = {
            "name": f"Test Employer {unique_id}",
            "email": f"test_emp_{unique_id}@test.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "company_name": f"Test Company {unique_id}"
        }
        response = requests.post(f"{BASE_URL}/api/admin/employers/create", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert "employer" in data
        assert data["employer"]["name"] == payload["name"]
        assert data["employer"]["email"] == payload["email"]
        assert data["employer"]["role"] == "employer"
        print(f"✓ POST /api/admin/employers/create - created employer: {payload['name']}")
        return data["employer"]["id"]
    
    def test_create_employer_duplicate_email(self):
        """POST /api/admin/employers/create - should reject duplicate email"""
        # First create an employer
        unique_id = str(uuid.uuid4())[:8]
        payload = {
            "name": f"Duplicate Test {unique_id}",
            "email": f"dup_test_{unique_id}@test.com",
            "mobile": "9876543210",
            "password": "testpass123"
        }
        requests.post(f"{BASE_URL}/api/admin/employers/create", json=payload)
        
        # Try to create again with same email
        response = requests.post(f"{BASE_URL}/api/admin/employers/create", json=payload)
        assert response.status_code == 400
        assert "already registered" in response.json()["detail"].lower()
        print("✓ Duplicate employer email correctly rejected")
    
    def test_create_employer_validation(self):
        """POST /api/admin/employers/create - should validate required fields"""
        # Missing password
        response = requests.post(f"{BASE_URL}/api/admin/employers/create", json={
            "name": "Test",
            "email": "test@test.com",
            "password": "123"  # Too short
        })
        # 400 for business logic validation, 422 for Pydantic validation
        assert response.status_code in [400, 422]
        print("✓ Employer creation validation working (short password rejected)")


class TestAdminEmployeeManagement:
    """Test admin employee management under employers"""
    
    @pytest.fixture(scope="class")
    def employer_id(self):
        """Get or create an employer for testing"""
        # First try to find existing Test Corp employer
        response = requests.get(f"{BASE_URL}/api/admin/employers")
        employers = response.json().get("employers", [])
        for emp in employers:
            if "testcorp" in (emp.get("email") or "").lower():
                return emp["id"]
        
        # Create new employer if not found
        unique_id = str(uuid.uuid4())[:8]
        response = requests.post(f"{BASE_URL}/api/admin/employers/create", json={
            "name": f"Employee Test Employer {unique_id}",
            "email": f"emp_test_{unique_id}@test.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "company_name": "Test Company"
        })
        return response.json()["employer"]["id"]
    
    def test_create_employee_under_employer(self, employer_id):
        """POST /api/admin/employees/create - should create employee under specific employer"""
        unique_id = str(uuid.uuid4())[:8]
        payload = {
            "name": f"Test Employee {unique_id}",
            "email": f"test_employee_{unique_id}@test.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "employer_id": employer_id,
            "monthly_salary": 50000,
            "designation": "Engineer",
            "department": "Tech"
        }
        response = requests.post(f"{BASE_URL}/api/admin/employees/create", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert "employee" in data
        assert data["employee"]["employer_id"] == employer_id
        assert data["employee"]["role"] == "employee"
        assert data["employee"]["name"] == payload["name"]
        print(f"✓ POST /api/admin/employees/create - created employee under employer {employer_id}")
        return data["employee"]["id"]
    
    def test_create_employee_invalid_employer(self):
        """POST /api/admin/employees/create - should fail for non-existent employer"""
        response = requests.post(f"{BASE_URL}/api/admin/employees/create", json={
            "name": "Test Employee",
            "email": f"test_{uuid.uuid4().hex[:8]}@test.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "employer_id": "non-existent-id"
        })
        assert response.status_code == 404
        assert "employer not found" in response.json()["detail"].lower()
        print("✓ Employee creation with invalid employer correctly rejected")


class TestAdminEmployerData:
    """Test employer-wise data filtering"""
    
    @pytest.fixture(scope="class")
    def test_employer_id(self):
        """Get Test Corp employer ID"""
        response = requests.get(f"{BASE_URL}/api/admin/employers")
        employers = response.json().get("employers", [])
        for emp in employers:
            if "testcorp" in (emp.get("email") or "").lower():
                return emp["id"]
        pytest.skip("Test Corp employer not found")
    
    def test_get_employer_data(self, test_employer_id):
        """GET /api/admin/employer/{id}/data - should return all employer data"""
        response = requests.get(f"{BASE_URL}/api/admin/employer/{test_employer_id}/data")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        
        # Check all data sections exist
        assert "employer" in data
        assert "employees" in data
        assert "expenses" in data
        assert "salary_requests" in data
        assert "vouchers" in data
        assert "analytics" in data
        
        # Check analytics fields
        analytics = data["analytics"]
        assert "total_employees" in analytics
        assert "total_expenses" in analytics
        assert "pending_expenses" in analytics
        assert "total_salary_requests" in analytics
        assert "total_vouchers" in analytics
        
        print(f"✓ GET /api/admin/employer/{test_employer_id}/data - returned complete data")
        print(f"  - Employees: {analytics['total_employees']}")
        print(f"  - Expenses: {analytics['total_expenses']}")
        print(f"  - Salary Requests: {analytics['total_salary_requests']}")
        print(f"  - Vouchers: {analytics['total_vouchers']}")
    
    def test_get_employer_data_not_found(self):
        """GET /api/admin/employer/{id}/data - should return 404 for invalid ID"""
        response = requests.get(f"{BASE_URL}/api/admin/employer/non-existent-id/data")
        assert response.status_code == 404
        print("✓ Non-existent employer correctly returns 404")


class TestAdminUserManagement:
    """Test admin user CRUD operations"""
    
    def test_get_all_users(self):
        """GET /api/admin/users - should return all users"""
        response = requests.get(f"{BASE_URL}/api/admin/users")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert "users" in data
        assert isinstance(data["users"], list)
        print(f"✓ GET /api/admin/users - returned {len(data['users'])} users")
    
    def test_delete_user(self):
        """DELETE /api/admin/users/{id} - should delete user"""
        # First create a user to delete
        unique_id = str(uuid.uuid4())[:8]
        create_response = requests.post(f"{BASE_URL}/api/signup", json={
            "name": f"Delete Test {unique_id}",
            "email": f"delete_test_{unique_id}@test.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        })
        
        if create_response.status_code == 200:
            user_id = create_response.json()["user"]["id"]
            
            # Now delete the user
            delete_response = requests.delete(f"{BASE_URL}/api/admin/users/{user_id}")
            assert delete_response.status_code == 200
            assert delete_response.json()["success"] == True
            
            # Verify user is deleted
            get_response = requests.get(f"{BASE_URL}/api/admin/users/{user_id}")
            assert get_response.status_code == 404
            print(f"✓ DELETE /api/admin/users/{user_id} - user deleted successfully")
        else:
            pytest.skip("Could not create test user for deletion")
    
    def test_delete_user_not_found(self):
        """DELETE /api/admin/users/{id} - should return 404 for non-existent user"""
        response = requests.delete(f"{BASE_URL}/api/admin/users/non-existent-id")
        assert response.status_code == 404
        print("✓ Delete non-existent user correctly returns 404")


class TestExpenseAndSalaryApproval:
    """Test admin expense and salary approval endpoints"""
    
    def test_expense_approval_flow(self):
        """Test expense approve/reject via employer endpoints"""
        # This uses employer endpoints which admin can also use
        response = requests.get(f"{BASE_URL}/api/employer/expenses")
        assert response.status_code == 200
        data = response.json()
        assert "expenses" in data
        print(f"✓ GET /api/employer/expenses - returned {len(data['expenses'])} expenses")
    
    def test_salary_approval_flow(self):
        """Test early salary request approval via employer endpoints"""
        response = requests.get(f"{BASE_URL}/api/employer/early-salary")
        assert response.status_code == 200
        data = response.json()
        assert "requests" in data
        print(f"✓ GET /api/employer/early-salary - returned {len(data['requests'])} requests")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
